import type { UserDto } from '@deeri/shared';
import { describe, expect, it } from 'vitest';
import {
  isParkingRoute,
  NEEDS_PARKING_ACCOUNT_NOTICE,
  NEEDS_PARKING_MANAGER_NOTICE,
  NEEDS_PARKING_REVERIFY_NOTICE,
  NEEDS_TEAM_FOR_PARKING_NOTICE,
  PARKING_WAITS_MANAGER_NOTICE,
  parkingAccess,
  parkingErrorFallback,
  resolveParkingRoute,
  type ParkingAccess,
} from './parking-access';

const solo: UserDto = {
  id: 'u1',
  loginId: 'deekee',
  nickname: '디키',
  name: null,
  slackId: 'U012AB3CD',
  character: { body: 0, hat: 0, face: 0, neck: 0 },
  team: null,
  pendingJoin: null,
  operator: false,
};
const inTeam = (parkingManager: boolean): UserDto => ({
  ...solo,
  team: { id: 't1', department: 'A', name: 'B', code: 'ABC234', role: 'member', welfareManager: false, assetManager: false, parkingManager, weeklyReportManager: false },
});

const member = (account: ParkingAccess['account']): ParkingAccess => ({ inTeam: true, isManager: false, account });
const manager = (account: ParkingAccess['account']): ParkingAccess => ({ inTeam: true, isManager: true, account });

describe('parkingAccess', () => {
  it('reads team membership and the parking manager flag', () => {
    expect(parkingAccess(null, null)).toEqual({ inTeam: false, isManager: false, account: null });
    expect(parkingAccess(solo, 'verified')).toEqual({ inTeam: false, isManager: false, account: 'verified' });
    expect(parkingAccess(inTeam(true), 'none')).toEqual({ inTeam: true, isManager: true, account: 'none' });
  });
});

describe('resolveParkingRoute', () => {
  it('leaves other routes alone', () => {
    expect(isParkingRoute('team')).toBe(false);
    expect(resolveParkingRoute('team', member(null))).toEqual({ route: 'team', notice: null });
  });

  it('sends someone without a team to the team screen', () => {
    const nobody: ParkingAccess = { inTeam: false, isManager: false, account: null };
    expect(resolveParkingRoute('parking-apply', nobody)).toEqual({ route: 'team', notice: NEEDS_TEAM_FOR_PARKING_NOTICE });
  });

  it('opens 신청 and 관리 for everyone once the account is verified', () => {
    for (const access of [member('verified'), manager('verified')]) {
      expect(resolveParkingRoute('parking-apply', access)).toEqual({ route: 'parking-apply', notice: null });
      expect(resolveParkingRoute('parking-manage', access)).toEqual({ route: 'parking-manage', notice: null });
    }
  });

  it('keeps 계정 for the parking manager', () => {
    expect(resolveParkingRoute('parking-account', manager('none'))).toEqual({ route: 'parking-account', notice: null });
    expect(resolveParkingRoute('parking-account', member('verified'))).toEqual({
      route: 'parking-manage',
      notice: NEEDS_PARKING_MANAGER_NOTICE,
    });
  });

  it('sends the manager to 계정 and a member to the team screen while the account is not verified', () => {
    expect(resolveParkingRoute('parking-apply', manager('none')).notice).toBe(NEEDS_PARKING_ACCOUNT_NOTICE);
    expect(resolveParkingRoute('parking-manage', manager('expired'))).toEqual({
      route: 'parking-account',
      notice: NEEDS_PARKING_REVERIFY_NOTICE,
    });
    expect(resolveParkingRoute('parking-manage', manager(null)).route).toBe('parking-account');
    expect(resolveParkingRoute('parking-apply', member('expired'))).toEqual({ route: 'team', notice: PARKING_WAITS_MANAGER_NOTICE });
  });
});

describe('parkingErrorFallback', () => {
  it('follows permission and state errors to the screen that can fix them', () => {
    expect(parkingErrorFallback('NOT_IN_TEAM', 'parking-apply', false)?.route).toBe('team');
    expect(parkingErrorFallback('FORBIDDEN', 'parking-account', false)?.route).toBe('parking-manage');
    expect(parkingErrorFallback('PARKING_NOT_VERIFIED', 'parking-apply', true)?.route).toBe('parking-account');
    expect(parkingErrorFallback('PARKING_EXPIRED', 'parking-manage', true)?.notice).toBe(NEEDS_PARKING_REVERIFY_NOTICE);
    expect(parkingErrorFallback('PARKING_NOT_VERIFIED', 'parking-apply', false)?.route).toBe('team');
  });

  it('stays put when already there or when the error is something else', () => {
    expect(parkingErrorFallback('FORBIDDEN', 'parking-manage', false)).toBeNull();
    expect(parkingErrorFallback('PARKING_EXPIRED', 'parking-account', true)).toBeNull();
    expect(parkingErrorFallback('NETWORK', 'parking-apply', true)).toBeNull();
  });
});
