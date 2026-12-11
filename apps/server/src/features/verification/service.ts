import {
  LIMITS,
  type VerificationConfirm,
  type VerificationConfirmResult,
  type VerificationPurpose,
  type VerificationRequest,
  type VerificationRequestResult,
} from '@deeri/shared';
import { MINUTE_MS, SECOND_MS, type Clock } from '../../lib/clock.js';
import { randomDigits, randomToken, safeEqual, sha256 } from '../../lib/crypto.js';
import { AppError } from '../../lib/errors.js';
import type { UserRepository } from '../auth/userRepository.js';
import type { VerificationRepository } from './repository.js';
import { CODE_TTL_MINUTES, type SenderLogger, type VerificationSender } from './sender.js';

const CODE_TTL_MS = CODE_TTL_MINUTES * MINUTE_MS;
const TOKEN_TTL_MS = 15 * MINUTE_MS;
const MAX_WRONG_ATTEMPTS = 5;
const REQUEST_INTERVAL_MS = 30 * SECOND_MS;
/** 코드를 새로 받아도 초기화되지 않는 한도. slackId 기준이라 IP를 바꿔도 피할 수 없다. */
const LIMIT_WINDOW_MS = 60 * MINUTE_MS;
const MAX_REQUESTS_PER_WINDOW = 5;
const MAX_FAILED_CONFIRMS_PER_WINDOW = 10;
/** 한도 계산에 쓰는 기록이 남아 있어야 하므로 LIMIT_WINDOW_MS보다 짧으면 안 된다. */
const STALE_AFTER_MS = LIMIT_WINDOW_MS;

export interface VerificationLogger extends SenderLogger {
  error(fields: object, message: string): void;
}

/** 인증 토큰 하나로 할 수 있는 아이디 중복 확인 횟수. 인증을 마친 사람도 아이디를 훑어볼 수는 없게 한다. */
export const MAX_LOGIN_ID_CHECKS_PER_TOKEN = 20;

export interface VerificationService {
  request(input: VerificationRequest, log: VerificationLogger): Promise<VerificationRequestResult>;
  confirm(input: VerificationConfirm): VerificationConfirmResult;
  /** 토큰을 쓰지 않고 유효한지만 확인해 slackId를 돌려준다. (비싼 해시 계산 전의 사전 확인용) */
  peekToken(token: string, purpose: VerificationPurpose): string;
  /** 토큰을 사용 처리하고 slackId를 돌려준다. 호출하는 쪽 트랜잭션 안에서 부른다. */
  consumeToken(token: string, purpose: VerificationPurpose): string;
  /**
   * 가입 중 아이디 중복 확인 한 번을 이 가입용 토큰에 적는다. 토큰은 소모되지 않는다.
   * 쓸 수 없는 토큰이면 VERIFICATION_TOKEN_INVALID, 토큰당 한도를 넘으면 RATE_LIMITED.
   */
  spendLoginIdCheck(token: string): void;
  /** 회원 탈퇴 때 부른다. 이 슬랙 아이디에 남은 인증번호·토큰·한도 기록을 지워, 처음부터 다시 가입할 수 있게 한다. */
  forget(slackId: string): void;
}

interface Deps {
  repo: VerificationRepository;
  users: UserRepository;
  sender: VerificationSender;
  clock: Clock;
}

function hashCode(slackId: string, purpose: VerificationPurpose, code: string): string {
  return sha256(`${slackId}:${purpose}:${code}`);
}

export function createVerificationService(deps: Deps): VerificationService {
  const { repo, users, sender, clock } = deps;
  const ok: VerificationRequestResult = { expiresInSeconds: CODE_TTL_MS / SECOND_MS };

  const assertNotThrottled = (slackId: string, now: number): void => {
    const last = repo.lastRequestedAt(slackId);
    if (last !== null && now - last < REQUEST_INTERVAL_MS) {
      throw new AppError('RATE_LIMITED', '인증번호는 30초에 한 번만 요청할 수 있습니다.');
    }
    const recent = repo.countEvents({ slackId, kind: 'request', since: now - LIMIT_WINDOW_MS });
    if (recent >= MAX_REQUESTS_PER_WINDOW) {
      throw new AppError(
        'RATE_LIMITED',
        '인증번호를 너무 많이 요청했습니다. 1시간 뒤에 다시 시도해 주세요.',
      );
    }
  };

  const recordRequest = (input: VerificationRequest, now: number): void => {
    repo.recordEvent({ ...input, kind: 'request', occurredAt: now });
  };

  /** 실패한 확인은 이유와 상관없이 모두 한도에 센다. */
  const failConfirm = (input: VerificationConfirm, now: number, error: AppError): never => {
    repo.recordEvent({
      slackId: input.slackId,
      purpose: input.purpose,
      kind: 'failed_confirm',
      occurredAt: now,
    });
    throw error;
  };

  const assertConfirmAllowed = (input: VerificationConfirm, now: number): void => {
    const failures = repo.countEvents({
      slackId: input.slackId,
      purpose: input.purpose,
      kind: 'failed_confirm',
      since: now - LIMIT_WINDOW_MS,
    });
    if (failures >= MAX_FAILED_CONFIRMS_PER_WINDOW) {
      throw new AppError(
        'RATE_LIMITED',
        '인증번호를 너무 많이 틀렸습니다. 1시간 뒤에 다시 시도해 주세요.',
      );
    }
  };

  const storeCode = (input: VerificationRequest, codeHash: string, now: number): void => {
    repo.replaceCode({
      slackId: input.slackId,
      purpose: input.purpose,
      codeHash,
      attempts: 0,
      expiresAt: now + CODE_TTL_MS,
      createdAt: now,
    });
  };

  const usableToken = (token: string, purpose: VerificationPurpose) => {
    const record = repo.findUsableToken(sha256(token), clock());
    if (!record || record.purpose !== purpose) throw new AppError('VERIFICATION_TOKEN_INVALID');
    return record;
  };

  return {
    async request(input, log) {
      const now = clock();
      const account = users.findBySlackId(input.slackId);
      if (input.purpose === 'signup' && account) throw new AppError('SLACK_ID_TAKEN');
      assertNotThrottled(input.slackId, now);
      repo.deleteStale(now - STALE_AFTER_MS);

      if (input.purpose === 'reset' && !account) {
        // 계정 유무가 드러나지 않도록, 아무도 모르는 값을 저장해 두고 똑같이 성공으로 답한다.
        storeCode(input, sha256(randomToken()), now);
        recordRequest(input, now);
        return ok;
      }

      const code = randomDigits(LIMITS.verificationCodeLength);
      storeCode(input, hashCode(input.slackId, input.purpose, code), now);
      try {
        const { devCode } = await sender.send({ ...input, code }, log);
        recordRequest(input, now);
        return devCode === undefined ? ok : { ...ok, devCode };
      } catch (error) {
        repo.deleteCode(input.slackId, input.purpose);
        log.error({ err: error, slackId: input.slackId }, 'failed to send verification code');
        throw new AppError('SLACK_SEND_FAILED');
      }
    },

    confirm(input) {
      const now = clock();
      assertConfirmAllowed(input, now);
      const record = repo.findCode(input.slackId, input.purpose);
      if (!record) return failConfirm(input, now, new AppError('VERIFICATION_INVALID'));
      if (record.expiresAt <= now) {
        return failConfirm(input, now, new AppError('VERIFICATION_EXPIRED'));
      }
      if (record.attempts >= MAX_WRONG_ATTEMPTS) {
        const message = '인증번호를 여러 번 틀렸습니다. 인증번호를 다시 요청해 주세요.';
        return failConfirm(input, now, new AppError('VERIFICATION_INVALID', message));
      }
      if (!safeEqual(record.codeHash, hashCode(input.slackId, input.purpose, input.code))) {
        repo.incrementAttempts(input.slackId, input.purpose);
        return failConfirm(input, now, new AppError('VERIFICATION_INVALID'));
      }

      repo.deleteCode(input.slackId, input.purpose);
      const verificationToken = randomToken();
      repo.insertToken({
        tokenHash: sha256(verificationToken),
        slackId: input.slackId,
        purpose: input.purpose,
        expiresAt: now + TOKEN_TTL_MS,
      });
      return { verificationToken, expiresInSeconds: TOKEN_TTL_MS / SECOND_MS };
    },

    peekToken: (token, purpose) => usableToken(token, purpose).slackId,

    forget: (slackId) => repo.deleteBySlackId(slackId),

    spendLoginIdCheck(token) {
      const record = usableToken(token, 'signup');
      if (repo.countLoginIdCheck(record.tokenHash) > MAX_LOGIN_ID_CHECKS_PER_TOKEN) {
        throw new AppError(
          'RATE_LIMITED',
          'ID 중복 확인을 너무 많이 했습니다. 정한 아이디로 가입을 진행하거나 슬랙 인증을 다시 해 주세요.',
        );
      }
    },

    consumeToken(token, purpose) {
      const record = usableToken(token, purpose);
      if (!repo.consumeToken(record.tokenHash, clock())) {
        throw new AppError('VERIFICATION_TOKEN_INVALID');
      }
      return record.slackId;
    },
  };
}
