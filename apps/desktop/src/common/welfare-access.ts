import type { UserDto, WelfareOverviewDto } from '@deeri/shared';
import type { ClientErrorCode } from './result';
import { isWelfareRoute, type PanelLocation, type PanelRoute, type WelfareRoute } from './routes';

/**
 * 복리후생비 화면을 누가 열 수 있는지. (순수 규칙)
 * 펫 메뉴, 메인 프로세스(패널을 여는 곳), 패널 라우터가 모두 이 규칙 하나를 쓴다.
 */
export interface WelfareAccess {
  inTeam: boolean;
  /** 우리카드 계정 인증 여부. 아직 서버에 묻지 못했으면 null(모름) */
  verified: boolean | null;
  /** 복후비 관리자가 내 전월 잔액을 기입했는지. 아직 모르면 null. false면 사용내역과 알림이 잠긴다. */
  balanceReady: boolean | null;
  isManager: boolean;
  /** 우리카드 로그인 실패가 쌓여 잠겼다(재인증 필요). 계정 말고는 모두 잠긴다. */
  blocked: boolean;
}

export const NEEDS_TEAM_NOTICE = '팀에 들어가야 복리후생비를 쓸 수 있습니다.';
export const NEEDS_VERIFY_NOTICE = '우리카드 계정을 먼저 인증해 주세요.';
export const NEEDS_MANAGER_NOTICE = '복후비 관리자만 쓸 수 있는 메뉴입니다.';
/** 메뉴 칩의 설명과 계정 화면으로 돌려보낼 때의 안내 */
export const NEEDS_BALANCE_NOTICE = '복후비 관리자가 전월 잔액을 입력하면 쓸 수 있습니다.';
/** 복후비 관리자 자신이 잠겨 있을 때: 팀원 관리에서 직접 풀 수 있다. */
export const NEEDS_OWN_BALANCE_NOTICE = '내 전월 잔액을 먼저 입력해 주세요. 입력하면 사용내역과 알림을 쓸 수 있습니다.';
/** 계정 화면의 인증 완료 상태에서 보여 주는 대기 안내 */
/** 잠긴 계정(blocked): 메뉴 칩의 설명과 계정 화면으로 돌려보낼 때의 안내 */
export const NEEDS_REVERIFY_NOTICE = '우리카드 재인증이 필요합니다';
export const BALANCE_WAITING_NOTICE = '인증 완료. 복후비 관리자가 전월 잔액을 입력하면 사용내역과 알림을 쓸 수 있습니다.';

/** 인증 전에도 열 수 있는 단 하나의 복후비 화면 */
export const WELFARE_ACCOUNT_ROUTE: WelfareRoute = 'welfare-account';
/** 복후비 관리자만 여는 화면 */
export const WELFARE_MANAGER_ROUTES: readonly WelfareRoute[] = ['welfare-download', 'welfare-admin'];
/** 권한이 없을 때 돌아가는 기본 화면 */
export const WELFARE_HOME_ROUTE: WelfareRoute = 'welfare-usage';
/** 전월 잔액이 기입돼야 열리는 화면 */
export const WELFARE_BALANCE_ROUTES: readonly WelfareRoute[] = ['welfare-usage', 'welfare-alarms'];
/** 복후비 관리자가 전월 잔액을 기입하는 화면(팀원 관리 탭이 처음에 열린다) */
export const WELFARE_ADMIN_ROUTE: WelfareRoute = 'welfare-admin';

export const isWelfareManagerRoute = (route: PanelRoute): boolean =>
  (WELFARE_MANAGER_ROUTES as readonly PanelRoute[]).includes(route);

export const isWelfareBalanceRoute = (route: PanelRoute): boolean =>
  (WELFARE_BALANCE_ROUTES as readonly PanelRoute[]).includes(route);

/**
 * 인증된 계정으로 볼지. 재인증하는 동안(verifying)에도 예전에 인증한 적이 있으면 잠그지 않는다:
 * 한 번도 인증하지 않은 사람에게만 badges.account가 켜진다.
 */
export function isWelfareVerified(overview: WelfareOverviewDto): boolean {
  if (overview.accountStatus === 'verified') return true;
  return overview.accountStatus === 'verifying' && !overview.badges.account;
}

/** 세션과 요약(overview)으로 접근 권한을 정한다. 요약을 아직 못 받았으면 관리자 여부는 세션을 따른다. */
export function welfareAccess(user: UserDto | null, overview: WelfareOverviewDto | null): WelfareAccess {
  if (!user?.team) return { inTeam: false, verified: false, balanceReady: false, isManager: false, blocked: false };
  if (!overview) {
    return { inTeam: true, verified: null, balanceReady: null, isManager: user.team.welfareManager, blocked: false };
  }
  return {
    inTeam: true,
    verified: isWelfareVerified(overview),
    balanceReady: overview.balanceReady,
    isManager: overview.isManager,
    blocked: overview.accountStatus === 'blocked',
  };
}

/** 전월 잔액이 아직 없을 때 가야 할 곳: 관리자는 직접 기입할 수 있는 관리자 설정으로, 그 밖에는 계정 화면으로. */
const balancePendingFallback = (isManager: boolean): PanelLocation =>
  isManager
    ? { route: WELFARE_ADMIN_ROUTE, notice: NEEDS_OWN_BALANCE_NOTICE }
    : { route: WELFARE_ACCOUNT_ROUTE, notice: NEEDS_BALANCE_NOTICE };

const stay = (route: PanelRoute): PanelLocation => ({ route, notice: null });

/**
 * 요청한 화면을 실제로 열 화면으로 바꾼다.
 * 팀이 없으면 팀 관리로, 잠겼거나(재인증 필요) 인증 전이면 계정으로, 관리자 전용인데 관리자가 아니면 사용내역으로,
 * 전월 잔액이 아직 없는데 사용내역·알림을 열면 계정(관리자는 관리자 설정)으로 보낸다.
 * 다운로드와 관리자 설정은 전월 잔액과 상관없이 열린다.
 */
export function resolveWelfareRoute(route: PanelRoute, access: WelfareAccess): PanelLocation {
  if (!isWelfareRoute(route)) return stay(route);
  if (!access.inTeam) return { route: 'team', notice: NEEDS_TEAM_NOTICE };
  if (route === WELFARE_ACCOUNT_ROUTE) return stay(route);
  if (access.blocked) return { route: WELFARE_ACCOUNT_ROUTE, notice: NEEDS_REVERIFY_NOTICE };
  if (access.verified === false) return { route: WELFARE_ACCOUNT_ROUTE, notice: NEEDS_VERIFY_NOTICE };
  if (isWelfareManagerRoute(route) && !access.isManager) {
    // 돌아갈 사용내역마저 잠겨 있으면 계정 화면까지 간다. 안내는 처음 막힌 이유를 말한다.
    const home = access.balanceReady === false ? WELFARE_ACCOUNT_ROUTE : WELFARE_HOME_ROUTE;
    return { route: home, notice: NEEDS_MANAGER_NOTICE };
  }
  if (isWelfareBalanceRoute(route) && access.balanceReady === false) return balancePendingFallback(access.isManager);
  return stay(route);
}

/** 화면이 알던 권한이 서버와 달랐다는 뜻의 오류 코드 */
export const WELFARE_ACCESS_ERROR_CODES: readonly ClientErrorCode[] = [
  'NOT_IN_TEAM',
  'WELFARE_NOT_VERIFIED',
  'WELFARE_REVERIFY_REQUIRED',
  'WELFARE_BALANCE_PENDING',
  'FORBIDDEN',
];

function errorFallback(code: ClientErrorCode, isManager: boolean): PanelLocation | null {
  switch (code) {
    case 'NOT_IN_TEAM':
      return { route: 'team', notice: NEEDS_TEAM_NOTICE };
    case 'WELFARE_NOT_VERIFIED':
      return { route: WELFARE_ACCOUNT_ROUTE, notice: NEEDS_VERIFY_NOTICE };
    case 'WELFARE_REVERIFY_REQUIRED':
      return { route: WELFARE_ACCOUNT_ROUTE, notice: NEEDS_REVERIFY_NOTICE };
    case 'WELFARE_BALANCE_PENDING':
      return balancePendingFallback(isManager);
    case 'FORBIDDEN':
      return { route: WELFARE_HOME_ROUTE, notice: NEEDS_MANAGER_NOTICE };
    default:
      return null;
  }
}

/**
 * 서버가 권한 오류를 돌려줬을 때 가야 할 화면. 막다른 화면에 남지 않게 한다.
 * 지금 화면이 곧 그 화면이면(다시 보내 봐야 같은 오류) null: 오류를 그대로 보여 준다.
 */
export function welfareErrorFallback(
  code: ClientErrorCode,
  current: PanelRoute,
  isManager: boolean,
): PanelLocation | null {
  const fallback = errorFallback(code, isManager);
  return fallback && fallback.route !== current ? fallback : null;
}
