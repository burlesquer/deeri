import type { UserDto } from '@deeri/shared';
import type { ClientErrorCode } from './result';
import { WEEKLY_REPORT_ROUTES, type PanelLocation, type PanelRoute, type WeeklyReportRoute } from './routes';

/**
 * 주간보고서 화면을 누가 열 수 있는지. (순수 규칙)
 * 작성과 현황은 팀이 있으면 누구나, 취합과 관리자 설정은 주간보고서 관리자만 연다.
 * 팀이 없으면 팀원 화면(팀을 만들거나 들어가는 곳)으로, 관리자 전용인데 관리자가 아니면 작성으로 보낸다.
 * 펫 메뉴, 메인 프로세스(패널을 여는 곳), 패널의 화면이 이 규칙 하나를 쓴다. 관리자인지는 내 정보(/me)를 따른다.
 */
export const NEEDS_TEAM_FOR_WEEKLY_REPORT_NOTICE = '팀에 들어가야 주간보고서를 쓸 수 있습니다.';
export const NEEDS_WEEKLY_REPORT_MANAGER_NOTICE = '주간보고서 관리자만 쓸 수 있는 메뉴입니다.';

/** 주간보고서의 첫 화면: 관리자 전용 화면을 열 수 없을 때 돌아가는 곳 */
export const WEEKLY_REPORT_HOME_ROUTE: WeeklyReportRoute = 'weekly-report-write';
const MANAGER_ROUTES: readonly PanelRoute[] = ['weekly-report-collect', 'weekly-report-admin'];

export interface WeeklyReportAccess {
  inTeam: boolean;
  /** 주간보고서 관리자인지 */
  isManager: boolean;
}

export const weeklyReportAccess = (user: UserDto | null): WeeklyReportAccess => ({
  inTeam: Boolean(user?.team),
  isManager: user?.team?.weeklyReportManager ?? false,
});

const TEAM_FALLBACK: PanelLocation = { route: 'team', notice: NEEDS_TEAM_FOR_WEEKLY_REPORT_NOTICE };
const HOME_FALLBACK: PanelLocation = { route: WEEKLY_REPORT_HOME_ROUTE, notice: NEEDS_WEEKLY_REPORT_MANAGER_NOTICE };

export const isWeeklyReportRoute = (route: PanelRoute): route is WeeklyReportRoute =>
  (WEEKLY_REPORT_ROUTES as readonly string[]).includes(route);

/** 요청한 화면을 실제로 열 화면으로 바꾼다. */
export function resolveWeeklyReportRoute(route: PanelRoute, access: WeeklyReportAccess): PanelLocation {
  if (!isWeeklyReportRoute(route)) return { route, notice: null };
  if (!access.inTeam) return TEAM_FALLBACK;
  return MANAGER_ROUTES.includes(route) && !access.isManager ? HOME_FALLBACK : { route, notice: null };
}

/** 서버가 권한 오류를 돌려줬을 때 가야 할 화면. 지금 화면이 곧 그 화면이거나 그 밖의 오류면 null: 화면에 그대로 보여 준다. */
export function weeklyReportErrorFallback(code: ClientErrorCode, current: PanelRoute): PanelLocation | null {
  if (code === 'NOT_IN_TEAM') return TEAM_FALLBACK;
  return code === 'FORBIDDEN' && current !== WEEKLY_REPORT_HOME_ROUTE ? HOME_FALLBACK : null;
}
