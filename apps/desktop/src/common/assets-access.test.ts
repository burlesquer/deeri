import type { UserDto } from '@deeri/shared';
import { describe, expect, it } from 'vitest';
import {
  ASSET_HOME_ROUTE,
  assetAccess,
  assetErrorFallback,
  isAssetManagerRoute,
  NEEDS_ASSET_MANAGER_NOTICE,
  NEEDS_TEAM_FOR_ASSETS_NOTICE,
  resolveAssetRoute,
} from './assets-access';
import { ASSET_ROUTES } from './routes';

const TO_TEAM = { route: 'team', notice: NEEDS_TEAM_FOR_ASSETS_NOTICE };
const TO_HOME = { route: 'assets-status', notice: NEEDS_ASSET_MANAGER_NOTICE };
const SOLO = { inTeam: false, isManager: false };
const MEMBER = { inTeam: true, isManager: false };
const MANAGER = { inTeam: true, isManager: true };

describe('asset routes', () => {
  it('are the three screens under the 자산 menu, with 현황 as home', () => {
    expect(ASSET_ROUTES).toEqual(['assets-status', 'assets-download', 'assets-admin']);
    expect(ASSET_HOME_ROUTE).toBe('assets-status');
  });

  it('keeps 취합 and 관리자 설정 for the asset manager', () => {
    expect(ASSET_ROUTES.filter(isAssetManagerRoute)).toEqual(['assets-download', 'assets-admin']);
    expect(isAssetManagerRoute('welfare-admin')).toBe(false);
  });
});

describe('assetAccess', () => {
  const team = (assetManager: boolean) => ({ team: { assetManager } }) as unknown as UserDto;

  it('reads team membership and the asset manager role from the user', () => {
    expect(assetAccess(null)).toEqual(SOLO);
    expect(assetAccess({ team: null } as unknown as UserDto)).toEqual(SOLO);
    expect(assetAccess(team(false))).toEqual(MEMBER);
    expect(assetAccess(team(true))).toEqual(MANAGER);
  });
});

describe('resolveAssetRoute', () => {
  it('leaves other screens alone', () => {
    expect(resolveAssetRoute('profile', SOLO)).toEqual({ route: 'profile', notice: null });
    expect(resolveAssetRoute('welfare-usage', SOLO)).toEqual({ route: 'welfare-usage', notice: null });
  });

  it('sends a team-less user to team management', () => {
    for (const route of ASSET_ROUTES) expect(resolveAssetRoute(route, SOLO)).toEqual(TO_TEAM);
  });

  it('opens 현황 for every team member', () => {
    expect(resolveAssetRoute('assets-status', MEMBER)).toEqual({ route: 'assets-status', notice: null });
    expect(resolveAssetRoute('assets-status', MANAGER)).toEqual({ route: 'assets-status', notice: null });
  });

  it('opens the manager screens only for the asset manager, and sends others to 현황 with the reason', () => {
    expect(resolveAssetRoute('assets-download', MANAGER)).toEqual({ route: 'assets-download', notice: null });
    expect(resolveAssetRoute('assets-admin', MANAGER)).toEqual({ route: 'assets-admin', notice: null });
    expect(resolveAssetRoute('assets-download', MEMBER)).toEqual(TO_HOME);
    expect(resolveAssetRoute('assets-admin', MEMBER)).toEqual(TO_HOME);
    expect(NEEDS_ASSET_MANAGER_NOTICE).toBe('자산 관리자만 쓸 수 있는 메뉴입니다.');
  });
});

describe('assetErrorFallback', () => {
  it('goes to team management when the server says the user has no team', () => {
    expect(assetErrorFallback('NOT_IN_TEAM', 'assets-status')).toEqual(TO_TEAM);
  });

  it('goes to 현황 when the server says the user is not the asset manager', () => {
    expect(assetErrorFallback('FORBIDDEN', 'assets-download')).toEqual(TO_HOME);
    expect(assetErrorFallback('FORBIDDEN', 'assets-admin')).toEqual(TO_HOME);
  });

  it('stays put when already on 현황, and for unrelated errors', () => {
    expect(assetErrorFallback('FORBIDDEN', 'assets-status')).toBeNull();
    expect(assetErrorFallback('ASSET_SUBMIT_CLOSED', 'assets-status')).toBeNull();
    expect(assetErrorFallback('NETWORK', 'assets-download')).toBeNull();
  });
});
