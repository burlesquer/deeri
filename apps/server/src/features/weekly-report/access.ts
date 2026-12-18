import { AppError } from '../../lib/errors.js';
import type { TeamMembership, UserRecord } from '../auth/userRepository.js';

/** 주간보고서 접근 규칙. 확인 순서: 팀원(NOT_IN_TEAM) → (관리 메뉴) 주간보고서 관리자(FORBIDDEN) */
export interface WeeklyReportAccess {
  /** 팀이 없으면 NOT_IN_TEAM */
  member(user: UserRecord): TeamMembership;
  /** 주간보고서 관리자가 아니면 FORBIDDEN */
  manager(user: UserRecord): TeamMembership;
}

export const WEEKLY_REPORT_MANAGER_ONLY = '주간보고서 관리자만 할 수 있습니다.';

export function createWeeklyReportAccess(): WeeklyReportAccess {
  const member = (user: UserRecord): TeamMembership => {
    if (!user.membership) throw new AppError('NOT_IN_TEAM');
    return user.membership;
  };

  return {
    member,
    manager(user) {
      const membership = member(user);
      if (!membership.weeklyReportManager) throw new AppError('FORBIDDEN', WEEKLY_REPORT_MANAGER_ONLY);
      return membership;
    },
  };
}
