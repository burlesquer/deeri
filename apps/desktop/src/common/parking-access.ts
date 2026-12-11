import type { ParkingAccountState, UserDto } from '@deeri/shared';
import type { ClientErrorCode } from './result';
import { PARKING_ROUTES, type PanelLocation, type PanelRoute, type ParkingRoute } from './routes';

/**
 * 주차 화면을 누가 열 수 있는지. (순수 규칙) 펫 메뉴, 메인 프로세스, 패널의 관문이 이 규칙 하나를 쓴다.
 * 신청과 관리는 팀원이면 누구나 열지만 아이파킹 계정이 인증돼 있어야 하고, 계정은 주차 관리자만 연다.
 * 계정이 인증되지 않았으면 주차 관리자는 계정 화면으로 가고, 팀원은 열 수 있는 화면이 없다(메뉴에서 잠긴다).
 */
export const PARKING_APPLY_ROUTE: ParkingRoute = 'parking-apply';
export const PARKING_MANAGE_ROUTE: ParkingRoute = 'parking-manage';
export const PARKING_ACCOUNT_ROUTE: ParkingRoute = 'parking-account';

export const NEEDS_TEAM_FOR_PARKING_NOTICE = '팀에 들어가야 주차를 쓸 수 있습니다.';
export const NEEDS_PARKING_MANAGER_NOTICE = '주차 관리자만 쓸 수 있는 메뉴입니다.';
export const NEEDS_PARKING_ACCOUNT_NOTICE = '주차 계정을 먼저 인증해 주세요.';
export const NEEDS_PARKING_REVERIFY_NOTICE = '주차 계정 재인증이 필요합니다';
/** 팀원에게: 주차 관리자가 인증해야 쓸 수 있다 */
export const PARKING_WAITS_MANAGER_NOTICE = '주차 관리자가 계정을 인증하면 쓸 수 있습니다.';

export const isParkingRoute = (route: PanelRoute): route is ParkingRoute =>
  (PARKING_ROUTES as readonly string[]).includes(route);

export interface ParkingAccess {
  inTeam: boolean;
  isManager: boolean;
  /** 팀의 아이파킹 계정 상태. 아직 모르면 null (잠가 두는 쪽으로 본다) */
  account: ParkingAccountState | null;
}

export const parkingAccess = (user: UserDto | null, account: ParkingAccountState | null): ParkingAccess => ({
  inTeam: Boolean(user?.team),
  isManager: user?.team?.parkingManager ?? false,
  account,
});

const TEAM_FALLBACK: PanelLocation = { route: 'team', notice: NEEDS_TEAM_FOR_PARKING_NOTICE };

/** 계정이 인증되지 않았을 때 보낼 곳: 주차 관리자는 계정 화면, 팀원은 팀원 화면(주차 관리자가 누구인지 보인다) */
function lockedFallback(access: ParkingAccess): PanelLocation {
  if (!access.isManager) return { route: 'team', notice: PARKING_WAITS_MANAGER_NOTICE };
  return {
    route: PARKING_ACCOUNT_ROUTE,
    notice: access.account === 'expired' ? NEEDS_PARKING_REVERIFY_NOTICE : NEEDS_PARKING_ACCOUNT_NOTICE,
  };
}

/** 요청한 화면을 실제로 열 화면으로 바꾼다. */
export function resolveParkingRoute(route: PanelRoute, access: ParkingAccess): PanelLocation {
  if (!isParkingRoute(route)) return { route, notice: null };
  if (!access.inTeam) return TEAM_FALLBACK;
  if (route === PARKING_ACCOUNT_ROUTE) {
    return access.isManager ? { route, notice: null } : { route: PARKING_MANAGE_ROUTE, notice: NEEDS_PARKING_MANAGER_NOTICE };
  }
  return access.account === 'verified' ? { route, notice: null } : lockedFallback(access);
}

/**
 * 서버가 권한·상태 오류를 돌려줬을 때 가야 할 화면. 그 밖의 오류면 null: 화면에 그대로 보여 준다.
 * 팀이 없으면(NOT_IN_TEAM) 팀원 화면, 주차 관리자가 아니면(FORBIDDEN) 관리 화면, 계정이 풀렸으면(PARKING_NOT_VERIFIED) 잠긴 쪽으로.
 */
export function parkingErrorFallback(code: ClientErrorCode, current: PanelRoute, isManager: boolean): PanelLocation | null {
  if (code === 'NOT_IN_TEAM') return TEAM_FALLBACK;
  if (code === 'FORBIDDEN') return current === PARKING_MANAGE_ROUTE ? null : { route: PARKING_MANAGE_ROUTE, notice: NEEDS_PARKING_MANAGER_NOTICE };
  if (code === 'PARKING_NOT_VERIFIED' || code === 'PARKING_EXPIRED') {
    const target = lockedFallback({ inTeam: true, isManager, account: code === 'PARKING_EXPIRED' ? 'expired' : 'none' });
    return target.route === current ? null : target;
  }
  return null;
}
