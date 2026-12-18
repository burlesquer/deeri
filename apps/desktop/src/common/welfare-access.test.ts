import type { UserDto, WelfareOverviewDto } from '@deeri/shared';
import { describe, expect, it } from 'vitest';
import { WELFARE_ROUTES } from './routes';
import {
  isWelfareVerified,
  NEEDS_BALANCE_NOTICE,
  NEEDS_MANAGER_NOTICE,
  NEEDS_OWN_BALANCE_NOTICE,
  NEEDS_REVERIFY_NOTICE,
  NEEDS_TEAM_NOTICE,
  NEEDS_VERIFY_NOTICE,
  resolveWelfareRoute,
  welfareAccess,
  welfareErrorFallback,
  type WelfareAccess,
} from './welfare-access';

const CHARACTER = { body: 0, hat: 0, face: 0, neck: 0 };
const user = (team: UserDto['team']): UserDto => ({
  id: 'u1',
  loginId: 'deekee',
  nickname: '디키',
  name: '홍길동',
  slackId: 'U012AB3CD',
  character: CHARACTER,
  team,
  pendingJoin: null,
  operator: false,
});
const team = (welfareManager: boolean): NonNullable<UserDto['team']> => ({
  id: 't1',
  department: '보안연구소',
  name: '디자인팀',
  code: 'ABC234',
  role: 'member',
  welfareManager,
  assetManager: false, parkingManager: false, weeklyReportManager: false,
});
const overview = (patch: Partial<WelfareOverviewDto> = {}): WelfareOverviewDto => ({
  accountStatus: 'verified',
  isManager: false,
  balanceReady: true,
  badges: { account: false, transactions: false, capture: false, members: false },
  captureMonth: null,
  ...patch,
});
const access = (patch: Partial<WelfareAccess> = {}): WelfareAccess => ({
  inTeam: true,
  verified: true,
  balanceReady: true,
  isManager: true,
  blocked: false,
  ...patch,
});

describe('isWelfareVerified', () => {
  it('is true for a verified account and false for one never verified', () => {
    expect(isWelfareVerified(overview())).toBe(true);
    expect(isWelfareVerified(overview({ accountStatus: 'none' }))).toBe(false);
  });

  it('keeps a previously verified account unlocked while it is being re-verified', () => {
    const badges = { account: false, transactions: false, capture: false, members: false };

    expect(isWelfareVerified(overview({ accountStatus: 'verifying', badges }))).toBe(true);
    expect(isWelfareVerified(overview({ accountStatus: 'verifying', badges: { ...badges, account: true } }))).toBe(false);
  });
});

describe('welfareAccess', () => {
  it('has no access at all without a session or a team', () => {
    expect(welfareAccess(null, null)).toEqual({
      inTeam: false,
      verified: false,
      balanceReady: false,
      isManager: false,
      blocked: false,
    });
    expect(welfareAccess(user(null), overview({ isManager: true }))).toEqual({
      inTeam: false,
      verified: false,
      balanceReady: false,
      isManager: false,
      blocked: false,
    });
  });

  it('does not know the verification state until the overview arrives, and uses the session for the role', () => {
    expect(welfareAccess(user(team(true)), null)).toEqual({
      inTeam: true,
      verified: null,
      balanceReady: null,
      isManager: true,
      blocked: false,
    });
  });

  it('trusts the overview over the session once it has arrived', () => {
    expect(welfareAccess(user(team(true)), overview({ isManager: false }))).toEqual({
      inTeam: true,
      verified: true,
      balanceReady: true,
      isManager: false,
      blocked: false,
    });
  });

  it('carries the previous-balance gate from the overview', () => {
    expect(welfareAccess(user(team(false)), overview({ balanceReady: false })).balanceReady).toBe(false);
  });
});

describe('resolveWelfareRoute', () => {
  it('leaves non-welfare routes alone whatever the access', () => {
    expect(resolveWelfareRoute('profile', access({ inTeam: false }))).toEqual({ route: 'profile', notice: null });
    expect(resolveWelfareRoute('mailplug-leave', access({ inTeam: false }))).toEqual({ route: 'mailplug-leave', notice: null });
  });

  it('sends every welfare route of a team-less user to the team screen with a notice', () => {
    for (const route of WELFARE_ROUTES) {
      expect(resolveWelfareRoute(route, access({ inTeam: false, verified: false, balanceReady: false, isManager: false }))).toEqual({
        route: 'team',
        notice: NEEDS_TEAM_NOTICE,
      });
    }
  });

  it('sends an unverified user to the account screen, except when already going there', () => {
    const unverified = access({ verified: false });

    expect(resolveWelfareRoute('welfare-account', unverified)).toEqual({ route: 'welfare-account', notice: null });
    for (const route of WELFARE_ROUTES.filter((id) => id !== 'welfare-account')) {
      expect(resolveWelfareRoute(route, unverified)).toEqual({ route: 'welfare-account', notice: NEEDS_VERIFY_NOTICE });
    }
  });

  it('sends a non-manager away from the manager-only screens to the usage screen', () => {
    const member = access({ isManager: false });

    expect(resolveWelfareRoute('welfare-download', member)).toEqual({ route: 'welfare-usage', notice: NEEDS_MANAGER_NOTICE });
    expect(resolveWelfareRoute('welfare-admin', member)).toEqual({ route: 'welfare-usage', notice: NEEDS_MANAGER_NOTICE });
    expect(resolveWelfareRoute('welfare-usage', member)).toEqual({ route: 'welfare-usage', notice: null });
    expect(resolveWelfareRoute('welfare-alarms', member)).toEqual({ route: 'welfare-alarms', notice: null });
  });

  it('checks verification before the manager role', () => {
    expect(resolveWelfareRoute('welfare-admin', access({ verified: false, isManager: false }))).toEqual({
      route: 'welfare-account',
      notice: NEEDS_VERIFY_NOTICE,
    });
  });

  it('lets a verified manager open everything', () => {
    for (const route of WELFARE_ROUTES) {
      expect(resolveWelfareRoute(route, access())).toEqual({ route, notice: null });
    }
  });

  it('does not bounce on verification while it is still unknown, but still applies the role', () => {
    expect(resolveWelfareRoute('welfare-usage', access({ verified: null }))).toEqual({ route: 'welfare-usage', notice: null });
    expect(resolveWelfareRoute('welfare-admin', access({ verified: null, isManager: false }))).toEqual({
      route: 'welfare-usage',
      notice: NEEDS_MANAGER_NOTICE,
    });
  });
});

describe('resolveWelfareRoute while the previous balance is pending', () => {
  const pendingMember = access({ balanceReady: false, isManager: false });
  const pendingManager = access({ balanceReady: false, isManager: true });

  it('sends a normal user from usage and alarms to the account screen with the reason', () => {
    for (const route of ['welfare-usage', 'welfare-alarms'] as const) {
      expect(resolveWelfareRoute(route, pendingMember)).toEqual({ route: 'welfare-account', notice: NEEDS_BALANCE_NOTICE });
    }
  });

  it('sends the manager from usage and alarms to the admin screen, where the balance can be entered', () => {
    for (const route of ['welfare-usage', 'welfare-alarms'] as const) {
      expect(resolveWelfareRoute(route, pendingManager)).toEqual({ route: 'welfare-admin', notice: NEEDS_OWN_BALANCE_NOTICE });
    }
  });

  it('keeps the account screen open for everyone and the manager screens open for the manager', () => {
    expect(resolveWelfareRoute('welfare-account', pendingMember)).toEqual({ route: 'welfare-account', notice: null });
    expect(resolveWelfareRoute('welfare-admin', pendingManager)).toEqual({ route: 'welfare-admin', notice: null });
  });

  it('never locks the download screen on missing balances', () => {
    expect(resolveWelfareRoute('welfare-download', pendingManager)).toEqual({ route: 'welfare-download', notice: null });
    expect(resolveWelfareRoute('welfare-download', access())).toEqual({ route: 'welfare-download', notice: null });
  });

  it('lands a pending non-manager on the account screen when a manager screen is refused', () => {
    expect(resolveWelfareRoute('welfare-admin', pendingMember)).toEqual({ route: 'welfare-account', notice: NEEDS_MANAGER_NOTICE });
  });

  it('asks for verification first when the user is not verified either', () => {
    expect(resolveWelfareRoute('welfare-usage', access({ verified: false, balanceReady: false }))).toEqual({
      route: 'welfare-account',
      notice: NEEDS_VERIFY_NOTICE,
    });
  });

  it('does not bounce while the balance state is still unknown', () => {
    expect(resolveWelfareRoute('welfare-usage', access({ balanceReady: null }))).toEqual({ route: 'welfare-usage', notice: null });
  });
});

describe('resolveWelfareRoute for a blocked account', () => {
  const blocked = access({ blocked: true, verified: false });
  const toAccount = { route: 'welfare-account', notice: NEEDS_REVERIFY_NOTICE };

  it('marks the access as blocked from the overview', () => {
    expect(welfareAccess(user(team(true)), overview({ accountStatus: 'blocked', isManager: true }))).toMatchObject({
      blocked: true,
      verified: false,
    });
    expect(welfareAccess(user(team(false)), overview()).blocked).toBe(false);
  });

  it('sends every welfare screen except the account screen to the account screen with the re-verify notice', () => {
    for (const route of WELFARE_ROUTES) {
      const expected = route === 'welfare-account' ? { route, notice: null } : toAccount;
      expect(resolveWelfareRoute(route, blocked)).toEqual(expected);
      expect(resolveWelfareRoute(route, { ...blocked, isManager: false })).toEqual(expected);
    }
  });

  it('wins over the manager and previous-balance rules', () => {
    expect(resolveWelfareRoute('welfare-admin', access({ blocked: true, verified: false, balanceReady: false }))).toEqual(toAccount);
    expect(resolveWelfareRoute('welfare-download', access({ blocked: true, isManager: false }))).toEqual(toAccount);
  });

  it('still sends a team-less user to the team screen first', () => {
    expect(resolveWelfareRoute('welfare-usage', access({ inTeam: false, blocked: true })).route).toBe('team');
  });

  it('routes WELFARE_REVERIFY_REQUIRED to the account screen, but not from the account screen itself', () => {
    expect(welfareErrorFallback('WELFARE_REVERIFY_REQUIRED', 'welfare-usage', false)).toEqual(toAccount);
    expect(welfareErrorFallback('WELFARE_REVERIFY_REQUIRED', 'welfare-admin', true)).toEqual(toAccount);
    expect(welfareErrorFallback('WELFARE_REVERIFY_REQUIRED', 'welfare-account', false)).toBeNull();
  });
});

describe('welfareErrorFallback', () => {
  it('maps access errors from the server to the screen the user should land on', () => {
    expect(welfareErrorFallback('NOT_IN_TEAM', 'welfare-usage', false)).toEqual({ route: 'team', notice: NEEDS_TEAM_NOTICE });
    expect(welfareErrorFallback('WELFARE_NOT_VERIFIED', 'welfare-alarms', false)).toEqual({
      route: 'welfare-account',
      notice: NEEDS_VERIFY_NOTICE,
    });
    expect(welfareErrorFallback('FORBIDDEN', 'welfare-admin', false)).toEqual({
      route: 'welfare-usage',
      notice: NEEDS_MANAGER_NOTICE,
    });
  });

  it('routes WELFARE_BALANCE_PENDING to the account screen, or to the admin screen for the manager', () => {
    expect(welfareErrorFallback('WELFARE_BALANCE_PENDING', 'welfare-usage', false)).toEqual({
      route: 'welfare-account',
      notice: NEEDS_BALANCE_NOTICE,
    });
    expect(welfareErrorFallback('WELFARE_BALANCE_PENDING', 'welfare-alarms', true)).toEqual({
      route: 'welfare-admin',
      notice: NEEDS_OWN_BALANCE_NOTICE,
    });
  });

  it('never points back at the screen that reported the error', () => {
    expect(welfareErrorFallback('WELFARE_NOT_VERIFIED', 'welfare-account', false)).toBeNull();
    expect(welfareErrorFallback('FORBIDDEN', 'welfare-usage', false)).toBeNull();
    expect(welfareErrorFallback('WELFARE_BALANCE_PENDING', 'welfare-admin', true)).toBeNull();
  });

  it('has no fallback for ordinary errors', () => {
    expect(welfareErrorFallback('NETWORK', 'welfare-usage', false)).toBeNull();
    expect(welfareErrorFallback('VALIDATION', 'welfare-usage', false)).toBeNull();
    expect(welfareErrorFallback('WELFARE_CAPTURE_NOT_FOUND', 'welfare-usage', false)).toBeNull();
    expect(welfareErrorFallback('WELFARE_SLACK_TOKEN_INVALID', 'welfare-admin', true)).toBeNull();
  });
});
