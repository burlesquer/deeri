import type { ParkingOverviewDto, UserDto } from '@deeri/shared';
import { describe, expect, it } from 'vitest';
import {
  menuItems,
  PARKING_ACCOUNT_ALERT_LABEL,
  PARKING_MENU_ID,
  PARKING_RESULT_ALERT_LABEL,
  parkingLockReason,
  parkingMenuItems,
} from './menu-items';

const solo: UserDto = {
  id: 'u1',
  loginId: 'deekee',
  nickname: '디키',
  name: '홍길동',
  slackId: 'U012AB3CD',
  character: { body: 0, hat: 0, face: 0, neck: 0 },
  team: null,
  pendingJoin: null,
  operator: false,
};

const inTeam = (parkingManager: boolean): UserDto => ({
  ...solo,
  team: {
    id: 't1',
    department: '보안연구소',
    name: '디자인팀',
    code: 'ABC234',
    role: 'member',
    welfareManager: false,
    assetManager: false,
    parkingManager,
    weeklyReportManager: false,
  },
});
const member = inTeam(false);
const manager = inTeam(true);

const overview = (patch: Partial<ParkingOverviewDto> = {}): ParkingOverviewDto => ({
  isManager: false,
  managerNickname: '루피',
  account: 'verified',
  pendingCount: 0,
  unseenCount: 0,
  ...patch,
});

const mainChip = (user: UserDto, parking: ParkingOverviewDto | null) =>
  menuItems({ user, level: 'main', requestCount: 0, overview: null, parking }).find((item) => item.id === PARKING_MENU_ID);

describe('the 주차 sub-menu', () => {
  it('shows 신청 and 관리 to everyone and 계정 only to the parking manager', () => {
    expect(parkingMenuItems(member, overview()).map((item) => item.label)).toEqual(['신청', '관리', '뒤로 가기']);
    expect(parkingMenuItems(manager, overview()).map((item) => item.label)).toEqual(['신청', '관리', '계정', '뒤로 가기']);
  });

  it('opens everything once the account is verified', () => {
    expect(parkingMenuItems(manager, overview()).every((item) => !item.disabled)).toBe(true);
  });

  it('locks 신청 and 관리 for a member until the manager verifies the account', () => {
    for (const account of ['none', 'expired'] as const) {
      const [apply, manage] = parkingMenuItems(member, overview({ account }));
      expect(apply?.lockReason).toBe('parking-waits-manager');
      expect(manage?.lockReason).toBe('parking-waits-manager');
    }
  });

  it('tells the manager to verify or re-verify, and keeps 계정 open with an alert', () => {
    expect(parkingLockReason('parking-apply', manager, overview({ account: 'none' }))).toBe('parking-no-account');
    expect(parkingLockReason('parking-manage', manager, overview({ account: 'expired' }))).toBe('parking-reverify');
    const account = parkingMenuItems(manager, overview({ account: 'none' })).find((item) => item.id === 'parking-account');
    expect(account).toMatchObject({ disabled: false, badge: { kind: 'auth', label: PARKING_ACCOUNT_ALERT_LABEL } });
  });

  it('stays locked while the summary has not arrived', () => {
    expect(parkingLockReason('parking-apply', member, null)).toBe('parking-checking');
    expect(parkingLockReason('parking-account', manager, null)).toBeNull();
  });

  it('marks waiting requests on 관리 for the manager only, with the count (capped at 99+) in the label', () => {
    const waiting = overview({ pendingCount: 3 });
    expect(parkingMenuItems(manager, waiting)[1]?.badge).toEqual({ kind: 'alert', label: '승인을 기다리는 주차 신청 3건' });
    expect(parkingMenuItems(member, waiting)[1]?.badge).toBeNull();
    expect(parkingMenuItems(manager, overview({ pendingCount: 120 }))[1]?.badge).toEqual({ kind: 'alert', label: '승인을 기다리는 주차 신청 99+건' });
  });

  it('marks 신청 when one of my requests was decided', () => {
    expect(parkingMenuItems(member, overview({ unseenCount: 1 }))[0]?.badge).toEqual({
      kind: 'alert',
      label: PARKING_RESULT_ALERT_LABEL,
    });
    expect(parkingMenuItems(member, overview())[0]?.badge).toBeNull();
  });
});

describe('the 주차 chip on the first menu', () => {
  it('is locked without a team', () => {
    expect(mainChip(solo, null)).toMatchObject({ icon: 'parking', disabled: true, lockReason: 'no-team' });
  });

  it('opens the sub-menu for a team member, quietly when nothing waits', () => {
    expect(mainChip(member, overview({ account: 'none' }))).toMatchObject({
      disabled: false,
      badge: null,
      action: { kind: 'submenu', level: 'parking' },
    });
  });

  it('puts the account alert before the waiting count for the manager', () => {
    expect(mainChip(manager, overview({ account: 'none', pendingCount: 2 }))?.badge).toMatchObject({ kind: 'auth' });
    expect(mainChip(manager, overview({ pendingCount: 2 }))?.badge).toEqual({ kind: 'alert', label: '승인을 기다리는 주차 신청 2건' });
    expect(mainChip(member, overview({ unseenCount: 1 }))?.badge).toMatchObject({ kind: 'alert' });
  });

  it('falls back to the first menu when the team is gone', () => {
    const labels = menuItems({ user: solo, level: 'parking', requestCount: 0, overview: null }).map((item) => item.label);
    expect(labels).toContain('내 정보');
  });
});
