import type { TeamDto, TeamLeaveRequest, TeamMemberDto } from '@deeri/shared';

/** 팀을 나갈 때 어떤 확인 창이 필요한지 */
export type LeavePlan =
  /** 팀원: 그냥 나간다. 복후비 관리자였다면 그 역할은 팀 관리자에게 돌아간다. */
  | { kind: 'member'; welfareManager: boolean }
  /** 다른 팀원이 있는 관리자: 넘겨받을 사람을 먼저 골라야 한다. 복후비 관리자도 겸하고 있었다면 함께 넘어간다. */
  | { kind: 'successor'; candidates: readonly TeamMemberDto[]; welfareManager: boolean }
  /** 혼자 남은 관리자: 나가면 팀이 삭제된다. */
  | { kind: 'dissolve' };

const isAdminOf = (team: TeamDto, userId: string): boolean =>
  team.members.some((member) => member.id === userId && member.role === 'admin');

const isWelfareManagerOf = (team: TeamDto, userId: string): boolean =>
  team.members.some((member) => member.id === userId && member.welfareManager);

export function leavePlan(team: TeamDto, userId: string): LeavePlan {
  const welfareManager = isWelfareManagerOf(team, userId);
  if (!isAdminOf(team, userId)) return { kind: 'member', welfareManager };
  const candidates = team.members.filter((member) => member.id !== userId);
  return candidates.length > 0 ? { kind: 'successor', candidates, welfareManager } : { kind: 'dissolve' };
}

/** 복후비 관리자가 나갈 때 덧붙이는 한 줄 */
export const WELFARE_RETURNS_TO_ADMIN_NOTE = '맡고 있던 복후비 관리자는 팀 관리자에게 돌아갑니다.';
export const WELFARE_GOES_WITH_ADMIN_NOTE = '복후비 관리자도 넘겨받는 팀원에게 함께 넘어갑니다.';

const withNote = (message: string, note: string | null): string => (note ? `${message}\n${note}` : message);

/** 확인 창 문구. 줄바꿈(\n)으로 나뉜 둘째 줄은 복후비 관리자에 대한 안내다. */
export function leaveMessage(plan: LeavePlan, teamName: string): string {
  switch (plan.kind) {
    case 'member':
      return withNote(`${teamName} 팀에서 나갈까요?`, plan.welfareManager ? WELFARE_RETURNS_TO_ADMIN_NOTE : null);
    case 'successor':
      return withNote(
        '관리자를 넘겨받을 팀원을 고르세요. 넘긴 뒤 팀에서 나갑니다.',
        plan.welfareManager ? WELFARE_GOES_WITH_ADMIN_NOTE : null,
      );
    case 'dissolve':
      return `팀원이 없어서 나가면 ${teamName} 팀이 삭제됩니다. 되돌릴 수 없습니다.`;
  }
}

/**
 * 서버에 보낼 나가기 요청. 아직 보낼 수 없으면(넘겨받을 사람을 고르지 않았거나, 고른 사람이 더는 팀원이 아니면) null.
 */
export function leaveRequest(plan: LeavePlan, successorId: string | null): TeamLeaveRequest | null {
  if (plan.kind !== 'successor') return {};
  const chosen = plan.candidates.some((member) => member.id === successorId);
  return chosen && successorId ? { successorId } : null;
}

/** 내가 관리자인 팀에서 승인을 기다리는 가입 요청 수. 관리자가 아니면 0. */
export function joinRequestCount(team: TeamDto, userId: string): number {
  return isAdminOf(team, userId) ? team.joinRequests.length : 0;
}

const BADGE_MAX = 99;

/** 메뉴 칩에 붙이는 숫자 배지. 보여 줄 것이 없으면 null. */
export function requestBadge(count: number): string | null {
  if (!Number.isFinite(count) || count < 1) return null;
  const whole = Math.floor(count);
  return whole > BADGE_MAX ? `${BADGE_MAX}+` : String(whole);
}
