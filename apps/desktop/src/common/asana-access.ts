import type { AsanaStatus } from './asana';
import { ASANA_ROUTES, type AsanaRoute, type PanelLocation, type PanelRoute } from './routes';

/** 아사나 화면을 누가 열 수 있는지. (순수 규칙) 펫 메뉴, 메인 프로세스, 패널이 모두 이 규칙 하나를 쓴다. */
export const ASANA_ACCOUNT_ROUTE: AsanaRoute = 'asana-account';
export const ASANA_ROOMS_ROUTE: AsanaRoute = 'asana-rooms';

/** 메뉴 칩의 설명과 계정 화면으로 돌려보낼 때의 안내 */
export const NEEDS_ASANA_ACCOUNT_NOTICE = '아사나 계정을 먼저 등록해 주세요.';
export const NEEDS_ASANA_REVERIFY_NOTICE = '아사나 재인증이 필요합니다';

export const isAsanaRoute = (route: PanelRoute): route is AsanaRoute =>
  (ASANA_ROUTES as readonly string[]).includes(route);

/** 요청한 화면을 실제로 열 화면으로 바꾼다: 토큰이 없거나 막혔으면 계정 화면만 열린다. */
export function resolveAsanaRoute(route: PanelRoute, status: AsanaStatus): PanelLocation {
  if (!isAsanaRoute(route) || route === ASANA_ACCOUNT_ROUTE || status === 'verified') return { route, notice: null };
  return {
    route: ASANA_ACCOUNT_ROUTE,
    notice: status === 'invalid' ? NEEDS_ASANA_REVERIFY_NOTICE : NEEDS_ASANA_ACCOUNT_NOTICE,
  };
}
