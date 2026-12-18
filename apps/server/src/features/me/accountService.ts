import type { AccountDeleteRequest, PasswordChangeRequest } from '@deeri/shared';
import { inTransaction, type Db } from '../../db/connection.js';
import { hashPassword, verifyPassword } from '../../lib/crypto.js';
import { AppError } from '../../lib/errors.js';
import type { SettleLedgers } from '../collections/settler.js';
import type { LoginGuard } from '../auth/loginGuard.js';
import type { AuthContext } from '../auth/service.js';
import type { SessionRepository } from '../auth/sessionRepository.js';
import type { UserRecord, UserRepository } from '../auth/userRepository.js';
import type { CodeGuessLimiter } from '../teams/codeGuessLimiter.js';
import type { JoinRequestRepository } from '../teams/joinRequestRepository.js';
import type { TeamService } from '../teams/service.js';
import type { VerificationService } from '../verification/service.js';

/** 현재 비밀번호를 확인한 뒤에만 할 수 있는 계정 변경. 로그인 아이디와 슬랙 아이디를 바꾸는 길은 없다. */
export interface AccountService {
  /** 호출한 세션만 남기고 그 사용자의 다른 세션을 모두 끊는다. */
  changePassword(context: AuthContext, input: PasswordChangeRequest): Promise<void>;
  /** 팀 처리는 팀 나가기와 같다. 끝나면 계정과 그에 딸린 모든 행이 사라진다. */
  deleteAccount(context: AuthContext, input: AccountDeleteRequest): Promise<void>;
}

interface Deps {
  db: Db;
  users: UserRepository;
  sessions: SessionRepository;
  joinRequests: JoinRequestRepository;
  teams: Pick<TeamService, 'detach'>;
  verification: Pick<VerificationService, 'forget'>;
  loginGuard: LoginGuard;
  codeGuesses: Pick<CodeGuessLimiter, 'forget'>;
  /** 막 끝난 취합의 내용을 남긴다 */
  settleLedgers: SettleLedgers;
}

export function createAccountService(deps: Deps): AccountService {
  const { db, users, sessions, joinRequests, teams, loginGuard } = deps;

  /**
   * 현재 비밀번호를 확인한다. 틀리면 로그인 실패 한도(계정당 시간당 10회)에 함께 쌓이고,
   * 한도에 닿았으면 비밀번호를 대조하지 않고 RATE_LIMITED로 끝난다.
   * 대조(비동기)하는 사이 계정이 바뀌었을 수 있으므로, 돌려주는 값은 다시 읽은 최신 사용자다.
   */
  const confirmPassword = async (user: UserRecord, password: string): Promise<UserRecord> => {
    const attempt = loginGuard.begin(user.loginId);
    if (!(await verifyPassword(password, user.passwordHash))) {
      throw new AppError('INVALID_CREDENTIALS');
    }
    loginGuard.succeed(attempt);
    const current = users.findById(user.id);
    if (!current) throw new AppError('UNAUTHORIZED');
    if (current.passwordHash !== user.passwordHash) throw new AppError('INVALID_CREDENTIALS');
    return current;
  };

  return {
    async changePassword({ user, tokenHash }, input) {
      const current = await confirmPassword(user, input.currentPassword);
      const passwordHash = await hashPassword(input.newPassword);
      inTransaction(db, () => {
        users.updatePasswordHash(current.id, passwordHash);
        sessions.deleteOthersOfUser(current.id, tokenHash);
      });
    },

    async deleteAccount({ user }, input) {
      const current = await confirmPassword(user, input.currentPassword);
      // 비밀번호를 대조하는 사이 기한이 지난 취합에도 이 사람의 것이 남아야 한다.
      deps.settleLedgers();
      const afterCommit = inTransaction(db, () => {
        const detached = current.membership
          ? teams.detach(current, input.successorId ? { successorId: input.successorId } : {})
          : null;
        joinRequests.deleteByUser(current.id);
        sessions.deleteByUser(current.id);
        loginGuard.clear(current.loginId);
        deps.codeGuesses.forget(current.id);
        deps.verification.forget(current.slackId);
        users.delete(current.id);
        return detached;
      });
      afterCommit?.();
    },
  };
}
