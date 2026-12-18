import { WELFARE_LIMITS } from '@deeri/shared';
import { AppError } from '../../lib/errors.js';
import type { TeamMembership, UserRecord } from '../auth/userRepository.js';
import type { WelfareAccountRecord, WelfareAccountRepository } from './accountRepository.js';
import type { WelfareSettingsRepository } from './settingsRepository.js';

export interface VerifiedMember {
  membership: TeamMembership;
  account: WelfareAccountRecord;
}

export type AccountStatus = 'none' | 'verified' | 'blocked';

/**
 * 복리후생비 접근 규칙. 확인 순서:
 * 팀원(NOT_IN_TEAM) → 인증(WELFARE_NOT_VERIFIED) → 잠기지 않음(WELFARE_REVERIFY_REQUIRED)
 * → (관리자 메뉴) 복후비 관리자(FORBIDDEN) → (사용내역·알림) 전월 잔액(WELFARE_BALANCE_PENDING)
 */
export interface WelfareAccess {
  /** 팀이 없으면 NOT_IN_TEAM */
  member(user: UserRecord): TeamMembership;
  /** 인증된 계정이 없으면 WELFARE_NOT_VERIFIED. 잠겨 있어도 통과한다(수집 계획 조회용). */
  verified(user: UserRecord): VerifiedMember;
  /** 인증됐고 잠기지 않았다. 잠겼으면 WELFARE_REVERIFY_REQUIRED */
  active(user: UserRecord): VerifiedMember;
  /** active + 복후비 관리자가 전월 잔액을 기입했다. 아니면 WELFARE_BALANCE_PENDING */
  ready(user: UserRecord): VerifiedMember;
  /** active + 복후비 관리자. 아니면 FORBIDDEN */
  manager(user: UserRecord): VerifiedMember;
  /** 로그인 실패가 한도만큼 쌓였는지 (인증한 적이 없어도 잠길 수 있다) */
  blocked(userId: string): boolean;
  statusOf(userId: string): AccountStatus;
  /** 전월 잔액이 기입됐는지 (0원도 기입한 것이다) */
  balanceReady(userId: string): boolean;
  /** 그 달에 전월 잔액이 있었는지: 처음 기입한 달부터 그렇다. */
  balanceReadyFor(userId: string, month: string): boolean;
  /** 그 팀의 인증된 팀원 모두 전월 잔액이 기입됐는지 */
  teamBalancesReady(teamId: string): boolean;
  /** DM을 받아도 되는 사람인지: 인증됐고, 잠기지 않았고, 전월 잔액이 기입됐다. */
  reachable(userId: string): boolean;
}

export function createWelfareAccess(
  accounts: WelfareAccountRepository,
  settings: Pick<WelfareSettingsRepository, 'balanceSince'>,
): WelfareAccess {
  const balanceReady = (userId: string): boolean => settings.balanceSince(userId) !== null;
  const blocked = (userId: string): boolean =>
    accounts.loginFailures(userId) >= WELFARE_LIMITS.loginFailuresBeforeBlock;

  const member = (user: UserRecord): TeamMembership => {
    if (!user.membership) throw new AppError('NOT_IN_TEAM');
    return user.membership;
  };

  const verified = (user: UserRecord): VerifiedMember => {
    const membership = member(user);
    const account = accounts.find(user.id);
    if (!account || account.teamId !== membership.teamId) {
      throw new AppError('WELFARE_NOT_VERIFIED');
    }
    return { membership, account };
  };

  const active = (user: UserRecord): VerifiedMember => {
    const found = verified(user);
    if (blocked(user.id)) throw new AppError('WELFARE_REVERIFY_REQUIRED');
    return found;
  };

  return {
    member,
    verified,
    active,
    blocked,
    balanceReady,
    balanceReadyFor: (userId, month) => {
      const since = settings.balanceSince(userId);
      return since !== null && since <= month;
    },
    statusOf: (userId) => {
      if (blocked(userId)) return 'blocked';
      return accounts.find(userId) ? 'verified' : 'none';
    },
    ready(user) {
      const found = active(user);
      if (!balanceReady(user.id)) throw new AppError('WELFARE_BALANCE_PENDING');
      return found;
    },
    manager(user) {
      const found = active(user);
      if (!found.membership.welfareManager) {
        throw new AppError('FORBIDDEN', '복후비 관리자만 할 수 있습니다.');
      }
      return found;
    },
    // 인증된 계정 행은 지금 그 팀에 있는 사람 것뿐이다(팀을 떠나면 지워진다).
    teamBalancesReady: (teamId) =>
      accounts.listByTeam(teamId).every((account) => balanceReady(account.userId)),
    reachable: (userId) =>
      accounts.find(userId) !== null && !blocked(userId) && balanceReady(userId),
  };
}
