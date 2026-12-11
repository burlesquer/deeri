import { randomUUID } from 'node:crypto';
import {
  DEFAULT_CHARACTER,
  type LoginIdCheckRequest,
  type LoginRequest,
  type PasswordResetRequest,
  type SessionResult,
  type SignupRequest,
} from '@deeri/shared';
import { inTransaction, type Db } from '../../db/connection.js';
import { DAY_MS, type Clock } from '../../lib/clock.js';
import { hashPassword, randomToken, sha256, verifyPassword } from '../../lib/crypto.js';
import { AppError } from '../../lib/errors.js';
import type { Presenter } from '../teams/presenter.js';
import type { VerificationService } from '../verification/service.js';
import type { LoginGuard } from './loginGuard.js';
import type { SessionRepository } from './sessionRepository.js';
import type { NewUser, UserRecord, UserRepository } from './userRepository.js';

const SESSION_TTL_MS = 30 * DAY_MS;
const BEARER_PATTERN = /^Bearer ([A-Za-z0-9_-]+)$/;

export interface AuthContext {
  user: UserRecord;
  tokenHash: string;
}

export interface AuthService {
  /**
   * 가입 중 아이디 중복 확인. 쓸 수 있는 가입용 인증 토큰이 있어야 답한다(토큰은 소모하지 않는다).
   * 참고용이다: 최종 판정은 signup이 한다.
   */
  checkLoginId(input: LoginIdCheckRequest): { available: boolean };
  signup(input: SignupRequest): Promise<SessionResult>;
  login(input: LoginRequest): Promise<SessionResult>;
  logout(context: AuthContext): void;
  resetPassword(input: PasswordResetRequest): Promise<void>;
  /** Authorization 헤더로 로그인한 사용자를 찾는다. 없거나 만료면 UNAUTHORIZED. */
  authenticate(authorizationHeader: string | undefined): AuthContext;
}

interface Deps {
  db: Db;
  users: UserRepository;
  sessions: SessionRepository;
  presenter: Presenter;
  verification: VerificationService;
  loginGuard: LoginGuard;
  clock: Clock;
}

export function createAuthService(deps: Deps): AuthService {
  const { db, users, sessions, presenter, verification, loginGuard, clock } = deps;

  // 없는 아이디로 로그인해도 scrypt를 한 번 돌려, 응답 시간으로 아이디 존재 여부가 드러나지 않게 한다.
  let dummyHash: Promise<string> | undefined;
  const getDummyHash = (): Promise<string> => {
    dummyHash ??= hashPassword(randomToken());
    return dummyHash;
  };

  const startSession = (user: UserRecord): SessionResult => {
    const token = randomToken();
    const now = clock();
    sessions.insert({
      tokenHash: sha256(token),
      userId: user.id,
      expiresAt: now + SESSION_TTL_MS,
      createdAt: now,
    });
    return { token, user: presenter.user(user) };
  };

  const createUser = (input: SignupRequest, passwordHash: string): UserRecord => {
    const slackId = verification.consumeToken(input.verificationToken, 'signup');
    if (users.findBySlackId(slackId)) throw new AppError('SLACK_ID_TAKEN');
    if (users.findByLoginId(input.loginId)) throw new AppError('LOGIN_ID_TAKEN');
    const user: NewUser = {
      id: randomUUID(),
      loginId: input.loginId,
      nickname: input.nickname,
      name: input.name,
      slackId,
      passwordHash,
      character: input.character ?? DEFAULT_CHARACTER,
      createdAt: clock(),
    };
    users.insert(user);
    return { ...user, membership: null };
  };

  return {
    checkLoginId(input) {
      verification.spendLoginIdCheck(input.verificationToken);
      return { available: users.findByLoginId(input.loginId) === null };
    },

    async signup(input) {
      // 비싼 해시 계산 전에 토큰부터 확인한다. 실제 소모는 트랜잭션 안에서 한다.
      verification.peekToken(input.verificationToken, 'signup');
      const passwordHash = await hashPassword(input.password);
      return inTransaction(db, () => startSession(createUser(input, passwordHash)));
    },

    async login(input) {
      // 막힌 계정이면 여기서 끝난다. 비밀번호는 대조하지 않는다. (없는 아이디도 같은 경로를 탄다.)
      const attempt = loginGuard.begin(input.loginId);
      const user = users.findByLoginId(input.loginId);
      const matches = await verifyPassword(
        input.password,
        user?.passwordHash ?? (await getDummyHash()),
      );
      if (!user || !matches) throw new AppError('INVALID_CREDENTIALS');
      loginGuard.succeed(attempt);
      sessions.deleteExpired(clock());
      return startSession(user);
    },

    logout(context) {
      sessions.deleteByTokenHash(context.tokenHash);
    },

    async resetPassword(input) {
      verification.peekToken(input.verificationToken, 'reset');
      const passwordHash = await hashPassword(input.newPassword);
      inTransaction(db, () => {
        const slackId = verification.consumeToken(input.verificationToken, 'reset');
        const user = users.findBySlackId(slackId);
        if (!user) throw new AppError('VERIFICATION_TOKEN_INVALID');
        users.updatePasswordHash(user.id, passwordHash);
        sessions.deleteByUser(user.id);
        loginGuard.clear(user.loginId);
      });
    },

    authenticate(authorizationHeader) {
      const token = BEARER_PATTERN.exec(authorizationHeader ?? '')?.[1];
      if (!token) throw new AppError('UNAUTHORIZED');
      const tokenHash = sha256(token);
      const session = sessions.findByTokenHash(tokenHash);
      if (!session) throw new AppError('UNAUTHORIZED');
      if (session.expiresAt <= clock()) {
        sessions.deleteByTokenHash(tokenHash);
        throw new AppError('UNAUTHORIZED');
      }
      const user = users.findById(session.userId);
      if (!user) throw new AppError('UNAUTHORIZED');
      return { user, tokenHash };
    },
  };
}
