import type { MailplugStatus } from './mailplug';
import { MAILPLUG_ROUTES, type MailplugRoute, type PanelLocation, type PanelRoute } from './routes';

/** 메일플러그 화면을 누가 열 수 있는지. (순수 규칙) 펫 메뉴, 메인 프로세스, 패널이 모두 이 규칙 하나를 쓴다. */
export const MAILPLUG_ACCOUNT_ROUTE: MailplugRoute = 'mailplug-account';
export const MAILPLUG_LEAVE_ROUTE: MailplugRoute = 'mailplug-leave';

/** 메뉴 칩의 설명과 계정 화면으로 돌려보낼 때의 안내 */
export const NEEDS_MAILPLUG_ACCOUNT_NOTICE = '메일플러그 계정을 먼저 인증해 주세요.';
export const NEEDS_MAILPLUG_REVERIFY_NOTICE = '메일플러그 재인증이 필요합니다';

export const isMailplugRoute = (route: PanelRoute): route is MailplugRoute =>
  (MAILPLUG_ROUTES as readonly string[]).includes(route);

/** 요청한 화면을 실제로 열 화면으로 바꾼다: 로그인하지 않았거나 풀렸으면 계정 화면만 열린다. */
export function resolveMailplugRoute(route: PanelRoute, status: MailplugStatus): PanelLocation {
  if (!isMailplugRoute(route) || route === MAILPLUG_ACCOUNT_ROUTE || status === 'verified') return { route, notice: null };
  return {
    route: MAILPLUG_ACCOUNT_ROUTE,
    notice: status === 'expired' ? NEEDS_MAILPLUG_REVERIFY_NOTICE : NEEDS_MAILPLUG_ACCOUNT_NOTICE,
  };
}
