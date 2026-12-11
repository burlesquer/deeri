import type { UserDto } from '@deeri/shared';
import type { ClientErrorCode } from './result';
import { isAssetRoute, type AssetRoute, type PanelLocation, type PanelRoute } from './routes';

/**
 * 자산 화면을 누가 열 수 있는지. (순수 규칙)
 * 현황은 팀원이면 누구나, 취합와 관리자 설정은 자산 관리자만 연다.
 * 펫 메뉴, 메인 프로세스(패널을 여는 곳), 패널의 관문이 이 규칙 하나를 쓴다. 자산 관리자인지는 내 정보(/me)를 따른다.
 */
export const NEEDS_TEAM_FOR_ASSETS_NOTICE = '팀에 들어가야 자산을 쓸 수 있습니다.';
export const NEEDS_ASSET_MANAGER_NOTICE = '자산 관리자만 쓸 수 있는 메뉴입니다.';

/** 자산의 첫 화면: 관리자 전용 화면을 열 수 없을 때 돌아가는 곳 */
export const ASSET_HOME_ROUTE: AssetRoute = 'assets-status';
const ASSET_MANAGER_ROUTES: readonly PanelRoute[] = ['assets-download', 'assets-admin'];

export const isAssetManagerRoute = (route: PanelRoute): boolean => ASSET_MANAGER_ROUTES.includes(route);

export interface AssetAccess {
  inTeam: boolean;
  /** 자산 관리자인지 */
  isManager: boolean;
}

export const assetAccess = (user: UserDto | null): AssetAccess => ({
  inTeam: Boolean(user?.team),
  isManager: user?.team?.assetManager ?? false,
});

const TEAM_FALLBACK: PanelLocation = { route: 'team', notice: NEEDS_TEAM_FOR_ASSETS_NOTICE };
const HOME_FALLBACK: PanelLocation = { route: ASSET_HOME_ROUTE, notice: NEEDS_ASSET_MANAGER_NOTICE };

/** 요청한 화면을 실제로 열 화면으로 바꾼다. 팀이 없으면 팀 관리로, 관리자 전용인데 자산 관리자가 아니면 현황으로 보낸다. */
export function resolveAssetRoute(route: PanelRoute, access: AssetAccess): PanelLocation {
  if (!isAssetRoute(route)) return { route, notice: null };
  if (!access.inTeam) return TEAM_FALLBACK;
  return isAssetManagerRoute(route) && !access.isManager ? HOME_FALLBACK : { route, notice: null };
}

/**
 * 서버가 권한 오류를 돌려줬을 때 가야 할 화면: 팀이 없으면(NOT_IN_TEAM) 팀 관리, 자산 관리자가 아니면(FORBIDDEN) 현황.
 * 지금 화면이 곧 그 화면이거나 그 밖의 오류면 null: 화면에 그대로 보여 준다.
 */
export function assetErrorFallback(code: ClientErrorCode, current: PanelRoute): PanelLocation | null {
  if (code === 'NOT_IN_TEAM') return TEAM_FALLBACK;
  return code === 'FORBIDDEN' && current !== ASSET_HOME_ROUTE ? HOME_FALLBACK : null;
}
