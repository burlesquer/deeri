import type {
  CollectorCredentials,
  CollectorVerifyResult,
  UserDto,
  WelfareAccountDto,
  WelfareVerifyRequest,
} from '@deeri/shared';
import { cardSuffixOf } from '@deeri/shared';
import { fail, ok, type Result } from '../../common/result';
import { maskCardLoginId, verifyFailureMessage, type LocalAccountState } from '../../common/welfare-account';
import { logError } from '../log';
import type { CollectApi, CollectRunner } from './collect-runner';
import { blocksUntilReverify } from './collect-steps';
import type { CredentialVault } from './credential-vault';
import type { VerifyLimiter } from './verify-limiter';

export const VERIFY_IN_PROGRESS_MESSAGE = '이미 인증하는 중입니다. 끝날 때까지 기다려 주세요.';
export const VERIFY_LIMITED_MESSAGE =
  '인증에 여러 번 실패했습니다. 우리카드 계정이 잠기지 않도록 한 시간 뒤에 다시 시도해 주세요.';
export const NO_SAFE_STORAGE_MESSAGE =
  '이 PC에서는 우리카드 계정을 안전하게 저장할 수 없어 인증할 수 없습니다.';
const SAVE_FAILED_MESSAGE = '우리카드 계정을 이 PC에 저장하지 못했습니다. 다시 시도해 주세요.';
const FAILURE_DETAIL_MAX = 300;

export interface VerifyServiceOptions {
  getUser: () => UserDto | null;
  vault: Pick<CredentialVault, 'available' | 'save'>;
  limiter: VerifyLimiter;
  collector: { verify(credentials: CollectorCredentials): Promise<CollectorVerifyResult> };
  api: Pick<CollectApi, 'reportVerified' | 'reportFailure'>;
  runner: Pick<CollectRunner, 'run' | 'cancel' | 'block' | 'unblock'>;
  onChanged: () => void;
  now: () => Date;
}

export interface VerifyService {
  /**
   * 인증을 시작한다. 받아들였으면 ok이고, 결과는 뒤에서 나와 welfare:changed로 알려진다(1~2분 걸린다).
   * 이미 돌고 있으면 WELFARE_VERIFY_IN_PROGRESS, 한 시간에 세 번 실패했으면 WELFARE_VERIFY_LIMITED.
   */
  start(user: UserDto, input: WelfareVerifyRequest): Promise<Result<{ started: true }>>;
  /** 이 PC에서 이 사용자의 인증이 돌고 있는지와 마지막 실패 */
  stateOf(userId: string): Pick<LocalAccountState, 'verifying' | 'lastFailure'>;
  /** 끝난 인증까지 기다린다(테스트와 종료 처리용). */
  settled(): Promise<void>;
}

/**
 * 우리카드 인증. 이 PC의 브라우저로 실제로 로그인해 보고, 성공하면 계정을 이 PC에만 저장한 뒤
 * 서버에는 가린 아이디와 카드번호(장부에 찍힌다)만 알린다. 비밀번호는 수집기와 보관함에만 건네고 기록하지 않는다.
 */
export function createVerifyService(options: VerifyServiceOptions): VerifyService {
  const { getUser, vault, limiter, collector, api, runner, onChanged, now } = options;
  let verifyingUserId: string | null = null;
  let current: Promise<void> = Promise.resolve();
  const lastFailures = new Map<string, NonNullable<WelfareAccountDto['lastFailure']>>();

  /** 그사이 로그아웃했거나 다른 사람이 로그인했으면 그 세션으로 서버에 알리지 않는다. */
  const stillSignedIn = (userId: string): boolean => getUser()?.id === userId;

  const succeed = async (userId: string, credentials: CollectorCredentials, cardNumber: string): Promise<void> => {
    if (!(await vault.save(userId, { ...credentials, cardNumber, reported: false }))) {
      lastFailures.set(userId, { reason: 'SITE_ERROR', message: SAVE_FAILED_MESSAGE, at: now().toISOString() });
      return;
    }
    runner.unblock(userId);
    if (!stillSignedIn(userId)) return;
    const reported = await api.reportVerified({
      cardLoginIdMasked: maskCardLoginId(credentials.loginId),
      cardNumber,
    });
    // 알리지 못했으면 reported: false로 남아, 다음 수집이 먼저 다시 알린다.
    if (reported.ok) await vault.save(userId, { ...credentials, cardNumber, reported: true });
  };

  const failed = async (userId: string, failure: Extract<CollectorVerifyResult, { ok: false }>): Promise<void> => {
    // 브라우저가 없어서 로그인해 보지도 못한 것은 시도로 세지 않는다.
    if (failure.reason !== 'BROWSER_NOT_FOUND') limiter.recordFailure(userId);
    const reported = stillSignedIn(userId)
      ? await api.reportFailure({ reason: failure.reason, detail: failure.detail.slice(0, FAILURE_DETAIL_MAX) })
      : null;
    const account = reported?.ok ? reported.data : null;
    if (blocksUntilReverify(account)) runner.block(userId);
    lastFailures.set(userId, {
      reason: failure.reason,
      message: verifyFailureMessage(failure.reason, account ? account.loginFailures : null),
      at: now().toISOString(),
    });
  };

  const work = async (userId: string, credentials: CollectorCredentials, cardNumber: string): Promise<void> => {
    let verified = false;
    try {
      const result = await collector.verify(credentials);
      if (result.ok) await succeed(userId, credentials, cardNumber);
      else await failed(userId, result);
      verified = result.ok && !lastFailures.has(userId);
    } catch {
      // 수집기는 던지지 않는다. 그래도 던졌다면 내용(입력값이 섞였을 수 있다)은 기록하지 않는다.
      logError('welfare-verify', '인증 중 예기치 않은 오류가 났습니다.');
      lastFailures.set(userId, {
        reason: 'SITE_ERROR',
        message: verifyFailureMessage('SITE_ERROR', null),
        at: now().toISOString(),
      });
    } finally {
      verifyingUserId = null;
      onChanged();
    }
    // 인증되자마자 밀린 수집을 한다.
    if (verified) void runner.run();
  };

  return {
    async start(user, input) {
      if (verifyingUserId !== null) return fail('WELFARE_VERIFY_IN_PROGRESS', VERIFY_IN_PROGRESS_MESSAGE);
      if (limiter.isLimited(user.id)) return fail('WELFARE_VERIFY_LIMITED', VERIFY_LIMITED_MESSAGE);
      // 확인하는 사이 두 번째 요청이 끼어들지 못하게 먼저 자리를 잡는다.
      verifyingUserId = user.id;
      if (!(await vault.available())) {
        verifyingUserId = null;
        return fail('INTERNAL', NO_SAFE_STORAGE_MESSAGE);
      }
      lastFailures.delete(user.id);
      // 자동 수집이 돌고 있으면 지금 하는 단계까지만 하게 한다. 수집기는 한 번에 하나씩이라 인증은 그 뒤에 돈다.
      runner.cancel();
      // 수집기에는 로그인 뒤 카드를 고를 때 쓰는 끝 4자리만 건넨다. 전체 번호는 보관함과 서버(장부용)로만 간다.
      current = work(
        user.id,
        { loginId: input.cardLoginId, password: input.cardPassword, cardSuffix: cardSuffixOf(input.cardNumber) },
        input.cardNumber,
      );
      return ok({ started: true });
    },
    stateOf: (userId) => ({
      verifying: verifyingUserId === userId,
      lastFailure: lastFailures.get(userId) ?? null,
    }),
    settled: () => current,
  };
}
