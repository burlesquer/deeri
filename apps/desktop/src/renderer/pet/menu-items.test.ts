import type { AssetOverviewDto, TeamSpaceOverviewDto, UserDto, WelfareOverviewDto } from '@deeri/shared';
import { describe, expect, it } from 'vitest';
import { PET_MENU_MAX_CHIPS } from '../../common/pet-layout';
import { PANEL_ROUTES } from '../../common/routes';
import { NEEDS_BALANCE_NOTICE, NEEDS_REVERIFY_NOTICE, NEEDS_VERIFY_NOTICE } from '../../common/welfare-access';
import {
  CHECKING_HINT,
  effectiveLevel,
  isTeamAdmin,
  menuItems,
  menuItemsForUser,
  menuStep,
  NEEDS_TEAM_HINT,
  WELFARE_MENU_ID,
  ASANA_MENU_ID,
  ASANA_NEWS_LABEL,
  hasMenuAlert,
  asanaLockReason,
  MAILPLUG_LOGIN_ALERT_LABEL,
  MAILPLUG_MENU_ID,
  mailplugLockReason,
  mailplugMenuItems,
  asanaMenuItems,
  ASSETS_ALERT_LABEL,
  ASSETS_MENU_ID,
  assetsMenuItems,
  weeklyReportMenuItems,
  WEEKLY_REPORT_ALERT_LABEL,
  welfareMenuItems,
  BOARD_ALERT_LABEL,
  NEEDS_TEAM_SPACE_HINT,
  SCHEDULE_ALERT_LABEL,
  TEAM_JOIN_ALERT_LABEL,
  TEAM_MENU_ID,
  TEAM_NEWS_ALERT_LABEL,
  teamMenuItems,
  type MenuBadge,
  type MenuItem,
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

const teamUser = (role: 'admin' | 'member', welfareManager = false): UserDto => ({
  ...solo,
  team: { id: 't1', department: '보안연구소', name: '디자인팀', code: 'ABC234', role, welfareManager, assetManager: false, parkingManager: false, weeklyReportManager: false },
});

const NO_BADGES = { account: false, transactions: false, capture: false, members: false };

const overview = (patch: Partial<WelfareOverviewDto> = {}): WelfareOverviewDto => ({
  accountStatus: 'verified',
  isManager: false,
  balanceReady: true,
  badges: NO_BADGES,
  captureMonth: null,
  ...patch,
});

const labels = (user: UserDto | null): string[] => menuItemsForUser(user).map((item) => item.label);
const names = (items: readonly MenuItem[]): string[] => items.map((item) => item.label);
const byLabel = (items: readonly MenuItem[], label: string): MenuItem => {
  const found = items.find((item) => item.label === label);
  if (!found) throw new Error(`no chip: ${label}`);
  return found;
};
/** 눌리는 칩의 이름 */
const enabled = (items: readonly MenuItem[]): string[] => names(items.filter((item) => !item.disabled));
const topChip = (user: UserDto, data: WelfareOverviewDto | null): MenuItem =>
  byLabel(menuItems({ user, level: 'main', requestCount: 0, overview: data }), '복리후생비');

describe('menuItemsForUser', () => {
  it('offers only login and signup when logged out', () => {
    expect(labels(null)).toEqual(['로그인', '회원가입', '숨기기']);
  });

  const LOGGED_IN_LABELS = ['복리후생비', '아사나', '메일플러그', '자산', '주차', '주간보고서', '팀', '내 정보', '숨기기'];

  it('shows the same menu, including team management, to every logged-in user', () => {
    expect(labels(solo)).toEqual(LOGGED_IN_LABELS);
    expect(labels(teamUser('member'))).toEqual(LOGGED_IN_LABELS);
    expect(labels(teamUser('admin'))).toEqual(LOGGED_IN_LABELS);
  });

  it('opens the 메일플러그 sub-menu under the id the old placeholder chip had', () => {
    const item = menuItemsForUser(solo).find((entry) => entry.label === '메일플러그');

    expect(item).toMatchObject({ id: 'mailplug', icon: 'mail', action: { kind: 'submenu', level: 'mailplug' } });
    expect(labels(solo)).not.toContain('연차');
  });

  it('leaves out the 슬랙 summary for now', () => {
    const all = [...labels(null), ...labels(teamUser('admin'))].join(' ');

    expect(all).not.toMatch(/슬랙|슬랙/);
  });

  it('puts 숨기기 last in both states, as its own enabled action with the sleep icon', () => {
    for (const user of [null, solo, teamUser('admin')]) {
      expect(menuItemsForUser(user).at(-1)).toEqual({
        id: 'hide',
        label: '숨기기',
        icon: 'sleep',
        action: { kind: 'hide' },
        disabled: false,
        lockReason: null,
        hint: null,
        badge: null,
      });
    }
  });

  it('makes every chip an action, a sub-menu, or a known panel route', () => {
    const routes: readonly string[] = PANEL_ROUTES;
    const manager = teamUser('admin', true);
    const all = [
      ...menuItemsForUser(manager),
      ...welfareMenuItems(manager, overview({ isManager: true })),
      ...assetsMenuItems({ ...manager, team: manager.team && { ...manager.team, assetManager: true, parkingManager: false, weeklyReportManager: false } }, null),
      ...weeklyReportMenuItems({ ...manager, team: manager.team && { ...manager.team, weeklyReportManager: true } }, null),
    ];

    for (const item of all) {
      if (item.action.kind === 'panel') expect(routes).toContain(item.action.route);
      else expect(['hide', 'welfare', 'asana', MAILPLUG_MENU_ID, ASSETS_MENU_ID, 'parking', 'weekly-report', TEAM_MENU_ID, 'back']).toContain(item.id);
    }
  });

  it('uses unique ids within each level and never shows more chips than the pet window has room for', () => {
    const manager = teamUser('admin', true);
    const levels = [
      menuItemsForUser({ ...manager, operator: true }),
      menuItemsForUser(manager),
      welfareMenuItems(manager, overview({ isManager: true })),
      teamMenuItems(manager, 3, null),
      assetsMenuItems({ ...manager, team: manager.team && { ...manager.team, assetManager: true, parkingManager: false, weeklyReportManager: false } }, null),
      weeklyReportMenuItems({ ...manager, team: manager.team && { ...manager.team, weeklyReportManager: true } }, null),
    ];

    for (const items of levels) {
      const ids = items.map((item) => item.id);
      expect(new Set(ids).size).toBe(ids.length);
      expect(items.length).toBeLessThanOrEqual(PET_MENU_MAX_CHIPS);
    }
  });
});

describe('the 주간보고서 chip', () => {
  const chip = (user: UserDto): MenuItem => byLabel(menuItemsForUser(user), '주간보고서');

  it('opens the same sub-menu for anyone in a team, manager or not', () => {
    const manager = teamUser('member');
    const reportManager: UserDto = { ...manager, team: manager.team && { ...manager.team, weeklyReportManager: true } };

    for (const user of [teamUser('member'), teamUser('admin'), reportManager]) {
      expect(chip(user)).toEqual({
        id: 'weekly-report',
        label: '주간보고서',
        icon: 'report',
        action: { kind: 'submenu', level: 'weeklyReport' },
        disabled: false,
        lockReason: null,
        hint: null,
        badge: null,
      });
    }
  });

  it('is locked without a team, and the character says why like the other team menus', () => {
    expect(chip(solo)).toMatchObject({ disabled: true, lockReason: 'no-team', hint: NEEDS_TEAM_HINT, badge: null });
    expect(menuStep(chip(solo))).toEqual({ kind: 'say', itemId: 'weekly-report', reason: 'no-team' });
  });
});

describe('the 주간보고서 sub-menu', () => {
  const member = teamUser('member');
  const manager: UserDto = { ...member, team: member.team && { ...member.team, weeklyReportManager: true } };
  const overview = (badge: boolean) => ({ isManager: false, managerNickname: '은행', badge });

  it('gives members writing and status, and the manager collecting and settings too', () => {
    expect(weeklyReportMenuItems(member, null).map((item) => item.label)).toEqual(['작성', '현황', '뒤로 가기']);
    expect(weeklyReportMenuItems(manager, null).map((item) => item.label)).toEqual([
      '작성',
      '현황',
      '취합',
      '관리자 설정',
      '뒤로 가기',
    ]);
  });

  it('marks 작성 and the main chip while a requested report is unsigned', () => {
    const mark = { kind: 'alert', label: WEEKLY_REPORT_ALERT_LABEL };
    expect(byLabel(weeklyReportMenuItems(member, overview(true)), '작성').badge).toEqual(mark);
    expect(byLabel(weeklyReportMenuItems(member, overview(false)), '작성').badge).toBeNull();
    const main = menuItems({ user: member, level: 'main', requestCount: 0, overview: null, weeklyReport: overview(true) });
    expect(byLabel(main, '주간보고서').badge).toEqual(mark);
  });

  it('falls back to the main menu when the user leaves the team', () => {
    expect(effectiveLevel('weeklyReport', solo)).toBe('main');
    expect(effectiveLevel('weeklyReport', member)).toBe('weeklyReport');
  });
});

describe('the 복리후생비 chip', () => {
  it('is first and opens the sub-menu instead of a panel', () => {
    expect(menuItemsForUser(teamUser('member'))[0]).toMatchObject({
      id: 'welfare',
      label: '복리후생비',
      icon: 'coin',
      action: { kind: 'submenu', level: 'welfare' },
      disabled: false,
      lockReason: null,
      hint: null,
    });
  });

  it('is disabled with a reason for a user without a team', () => {
    expect(menuItemsForUser(solo)[0]).toMatchObject({
      disabled: true,
      lockReason: 'no-team',
      hint: NEEDS_TEAM_HINT,
      badge: null,
    });
    expect(NEEDS_TEAM_HINT).toBe('팀에 들어가야 쓸 수 있습니다');
  });

  it('carries the alert when any visible sub-item has one', () => {
    const member = teamUser('member');

    expect(topChip(member, overview()).badge).toBeNull();
    expect(topChip(member, null).badge).toBeNull();
    expect(topChip(member, overview({ badges: { ...NO_BADGES, capture: true } })).badge).toMatchObject({ kind: 'alert' });
    expect(
      topChip(member, overview({ accountStatus: 'none', balanceReady: false, badges: { ...NO_BADGES, account: true } })).badge,
    ).toMatchObject({ kind: 'auth' });
    // 인증이 먼저다: 확인할 내역이 함께 있어도 처음 메뉴의 칩에는 자물쇠가 붙는다.
    expect(
      topChip(member, overview({ accountStatus: 'none', badges: { ...NO_BADGES, account: true, capture: true } })).badge,
    ).toMatchObject({ kind: 'auth' });
  });

  it('ignores the members alert for someone who cannot see 관리자 설정', () => {
    const data = overview({ badges: { ...NO_BADGES, members: true } });

    expect(topChip(teamUser('member'), data).badge).toBeNull();
    expect(topChip(teamUser('member', true), { ...data, isManager: true }).badge).toMatchObject({ kind: 'alert' });
  });
});

describe('the team chip', () => {
  const space = (unreadPosts = 0, newCommentPosts = 0, newEntries = 0): TeamSpaceOverviewDto => ({
    board: { unreadPosts, newCommentPosts },
    schedule: { newEntries },
  });
  const mainChip = (user: UserDto, requestCount: number, teamSpace: TeamSpaceOverviewDto | null = null): MenuItem =>
    byLabel(menuItems({ user, level: 'main', requestCount, overview: null, teamSpace }), '팀');
  const COUNT_3: MenuBadge = { kind: 'alert', label: '가입 요청 3건' };

  it('opens the team sub-menu with the flag icon, with or without a team', () => {
    for (const user of [solo, teamUser('member'), teamUser('admin')]) {
      expect(mainChip(user, 0)).toMatchObject({
        id: TEAM_MENU_ID,
        icon: 'flag',
        action: { kind: 'submenu', level: 'team' },
        disabled: false,
        lockReason: null,
      });
      expect(menuStep(mainChip(user, 0))).toEqual({ kind: 'level', level: 'team' });
    }
  });

  it('shows the pending join request count to the team admin only', () => {
    expect(mainChip(teamUser('admin'), 3).badge).toEqual(COUNT_3);
    expect(mainChip(teamUser('admin'), 0).badge).toBeNull();
    expect(mainChip(teamUser('member'), 3).badge).toBeNull();
  });

  it('asks a user without a team to make or join one with the alert mark', () => {
    expect(mainChip(solo, 0).badge).toEqual({ kind: 'auth', label: TEAM_JOIN_ALERT_LABEL });
    expect(TEAM_JOIN_ALERT_LABEL).toBe('팀을 만들거나 들어가 주세요');
  });

  it('carries the alert when the board or the schedule has something new, and the alert wins over the count', () => {
    const alert: MenuBadge = { kind: 'alert', label: TEAM_NEWS_ALERT_LABEL };

    expect(mainChip(teamUser('member'), 0, space(1)).badge).toEqual(alert);
    expect(mainChip(teamUser('member'), 0, space(0, 1)).badge).toEqual(alert);
    expect(mainChip(teamUser('member'), 0, space(0, 0, 2)).badge).toEqual(alert);
    expect(mainChip(teamUser('admin'), 3, space(1)).badge).toEqual(alert);
    expect(mainChip(teamUser('admin'), 3, space()).badge).toEqual(COUNT_3);
    expect(mainChip(teamUser('member'), 0, space()).badge).toBeNull();
  });

  it('ignores a stale team space overview for a user who has left the team', () => {
    expect(mainChip(solo, 0, space(5, 5, 5)).badge).toEqual({ kind: 'auth', label: TEAM_JOIN_ALERT_LABEL });
  });
});

describe('teamMenuItems', () => {
  const space = (unreadPosts = 0, newCommentPosts = 0, newEntries = 0): TeamSpaceOverviewDto => ({
    board: { unreadPosts, newCommentPosts },
    schedule: { newEntries },
  });
  const member = teamUser('member');
  const admin = teamUser('admin');

  it('lists 팀원, 게시판, 일정 and 뒤로 가기 with their icons and routes', () => {
    const items = teamMenuItems(member, 0, space());

    expect(names(items)).toEqual(['팀원', '게시판', '일정', '뒤로 가기']);
    expect(items.map((entry) => entry.icon)).toEqual(['face', 'list', 'cal', 'prev']);
    expect(items.slice(0, 3).map((entry) => entry.action)).toEqual([
      { kind: 'panel', route: 'team' },
      { kind: 'panel', route: 'team-board' },
      { kind: 'panel', route: 'team-schedule' },
    ]);
    expect(menuStep(byLabel(items, '뒤로 가기'))).toEqual({ kind: 'level', level: 'main' });
    expect(menuStep(byLabel(items, '게시판'))).toEqual({ kind: 'close', action: { kind: 'panel', route: 'team-board' } });
  });

  it('is shown at the team level, which stays open without a team', () => {
    expect(effectiveLevel('team', solo)).toBe('team');
    expect(effectiveLevel('team', member)).toBe('team');
    expect(effectiveLevel('team', null)).toBe('main');
    expect(names(menuItems({ user: solo, level: 'team', requestCount: 0, overview: null }))).toEqual([
      '팀원',
      '게시판',
      '일정',
      '뒤로 가기',
    ]);
  });

  describe('without a team', () => {
    const items = teamMenuItems(solo, 0, null);

    it('locks the board and the schedule with the make-or-join reason', () => {
      for (const label of ['게시판', '일정']) {
        expect(byLabel(items, label)).toMatchObject({
          disabled: true,
          lockReason: 'no-team-space',
          hint: NEEDS_TEAM_SPACE_HINT,
          badge: null,
        });
      }
      expect(menuStep(byLabel(items, '게시판'))).toEqual({ kind: 'say', itemId: 'team-board', reason: 'no-team-space' });
      expect(menuStep(byLabel(items, '일정'))).toEqual({ kind: 'say', itemId: 'team-schedule', reason: 'no-team-space' });
    });

    it('keeps 팀원 open with the alert mark, since that is where a team is made or joined', () => {
      expect(byLabel(items, '팀원')).toMatchObject({
        disabled: false,
        badge: { kind: 'auth', label: TEAM_JOIN_ALERT_LABEL },
      });
    });

    it('ignores any overview it is given', () => {
      expect(teamMenuItems(solo, 3, space(1, 1, 1))).toEqual(items);
    });
  });

  describe('with a team', () => {
    const badgeOf = (user: UserDto, requestCount: number, data: TeamSpaceOverviewDto | null, label: string) =>
      byLabel(teamMenuItems(user, requestCount, data), label).badge;

    it('opens every chip', () => {
      expect(enabled(teamMenuItems(member, 0, null))).toEqual(['팀원', '게시판', '일정', '뒤로 가기']);
    });

    it('puts the join request count on 팀원 for the admin only', () => {
      expect(badgeOf(admin, 3, space(), '팀원')).toEqual({ kind: 'alert', label: '가입 요청 3건' });
      expect(badgeOf(member, 3, space(), '팀원')).toBeNull();
      expect(badgeOf(admin, 0, space(), '팀원')).toBeNull();
    });

    it('marks 게시판 for unread posts or new comments on my posts', () => {
      const alert = { kind: 'alert', label: BOARD_ALERT_LABEL };

      expect(badgeOf(member, 0, space(2), '게시판')).toEqual(alert);
      expect(badgeOf(member, 0, space(0, 1), '게시판')).toEqual(alert);
      expect(badgeOf(member, 0, space(0, 0, 4), '게시판')).toBeNull();
      expect(badgeOf(member, 0, null, '게시판')).toBeNull();
    });

    it('marks 일정 for new entries only', () => {
      expect(badgeOf(member, 0, space(0, 0, 1), '일정')).toEqual({ kind: 'alert', label: SCHEDULE_ALERT_LABEL });
      expect(badgeOf(member, 0, space(3, 3), '일정')).toBeNull();
      expect(badgeOf(member, 0, null, '일정')).toBeNull();
    });

    it('never marks 뒤로 가기', () => {
      expect(badgeOf(admin, 3, space(1, 1, 1), '뒤로 가기')).toBeNull();
    });
  });
});

describe('welfareMenuItems', () => {
  const MEMBER_LABELS = ['사용내역', '알림', '계정', '뒤로 가기'];
  const MANAGER_LABELS = ['사용내역', '알림', '계정', '취합', '관리자 설정', '뒤로 가기'];
  const member = teamUser('member');
  const manager = teamUser('member', true);

  it('lists the member items, and the two manager items only for the welfare manager', () => {
    expect(names(welfareMenuItems(member, overview()))).toEqual(MEMBER_LABELS);
    expect(names(welfareMenuItems(manager, overview({ isManager: true })))).toEqual(MANAGER_LABELS);
  });

  it('trusts the overview over the session for who the manager is, and the session until the overview arrives', () => {
    expect(names(welfareMenuItems(manager, overview({ isManager: false })))).toEqual(MEMBER_LABELS);
    expect(names(welfareMenuItems(manager, null))).toEqual(MANAGER_LABELS);
  });

  it('routes each item to its panel screen and ends with 뒤로 가기', () => {
    const items = welfareMenuItems(manager, overview({ isManager: true }));

    expect(items.map((item) => item.action)).toEqual([
      { kind: 'panel', route: 'welfare-usage' },
      { kind: 'panel', route: 'welfare-alarms' },
      { kind: 'panel', route: 'welfare-account' },
      { kind: 'panel', route: 'welfare-download' },
      { kind: 'panel', route: 'welfare-admin' },
      { kind: 'back' },
    ]);
  });

  describe('gating', () => {
    const never = { accountStatus: 'none', balanceReady: false, badges: { ...NO_BADGES, account: true } } as const;

    it('unverified: only 계정 and 뒤로 가기 are enabled, for a member and for the manager', () => {
      const memberItems = welfareMenuItems(member, overview(never));
      const managerItems = welfareMenuItems(manager, overview({ ...never, isManager: true }));

      expect(enabled(memberItems)).toEqual(['계정', '뒤로 가기']);
      expect(enabled(managerItems)).toEqual(['계정', '뒤로 가기']);
      expect(byLabel(memberItems, '사용내역').hint).toBe(NEEDS_VERIFY_NOTICE);
      expect(byLabel(memberItems, '사용내역').lockReason).toBe('not-verified');
      expect(byLabel(managerItems, '관리자 설정').hint).toBe(NEEDS_VERIFY_NOTICE);
    });

    it('counts a first verification that is still running as unverified', () => {
      const running = overview({ ...never, accountStatus: 'verifying' });

      expect(enabled(welfareMenuItems(member, running))).toEqual(['계정', '뒤로 가기']);
    });

    it('verified member waiting for the previous balance: 사용내역 and 알림 are locked with the reason', () => {
      const items = welfareMenuItems(member, overview({ balanceReady: false }));

      expect(enabled(items)).toEqual(['계정', '뒤로 가기']);
      expect(byLabel(items, '사용내역').hint).toBe(NEEDS_BALANCE_NOTICE);
      expect(byLabel(items, '알림').hint).toBe(NEEDS_BALANCE_NOTICE);
      expect(byLabel(items, '알림').lockReason).toBe('balance-missing');
      expect(NEEDS_BALANCE_NOTICE).toBe('복후비 관리자가 전월 잔액을 입력하면 쓸 수 있습니다.');
    });

    it('verified manager waiting for their own balance: 취합 and 관리자 설정 stay enabled', () => {
      const items = welfareMenuItems(
        manager,
        overview({ isManager: true, balanceReady: false, badges: { ...NO_BADGES, members: true } }),
      );

      expect(enabled(items)).toEqual(['계정', '취합', '관리자 설정', '뒤로 가기']);
      expect(byLabel(items, '사용내역').hint).toBe(NEEDS_BALANCE_NOTICE);
      // 관리자 자신에게는 말풍선이 "내 전월 잔액을 먼저 입력해 주세요"라고 한다.
      expect(byLabel(items, '사용내역').lockReason).toBe('own-balance-missing');
      expect(byLabel(items, '취합').hint).toBeNull();
      expect(byLabel(items, '취합').lockReason).toBeNull();
    });

    it('never locks 취합 because another member has no balance yet', () => {
      const items = welfareMenuItems(
        manager,
        overview({ isManager: true, balanceReady: true, badges: { ...NO_BADGES, members: true } }),
      );

      expect(enabled(items)).toEqual(MANAGER_LABELS);
    });

    it('ready: every item is enabled and carries no hint', () => {
      const all = [...welfareMenuItems(manager, overview({ isManager: true })), ...welfareMenuItems(member, overview())];

      for (const item of all) {
        expect(item.disabled).toBe(false);
        expect(item.hint).toBeNull();
      }
    });

    it('before the overview arrives: everything but 계정 and 뒤로 가기 waits', () => {
      const items = welfareMenuItems(manager, null);

      expect(enabled(items)).toEqual(['계정', '뒤로 가기']);
      expect(byLabel(items, '사용내역').hint).toBe(CHECKING_HINT);
      expect(byLabel(items, '사용내역').lockReason).toBe('checking');
    });
  });

  describe('a blocked account', () => {
    const blocked = { accountStatus: 'blocked', badges: { ...NO_BADGES, account: true } } as const;

    it('enables only 계정 and 뒤로 가기, for a member and for the manager', () => {
      expect(enabled(welfareMenuItems(member, overview(blocked)))).toEqual(['계정', '뒤로 가기']);
      expect(enabled(welfareMenuItems(manager, overview({ ...blocked, isManager: true })))).toEqual(['계정', '뒤로 가기']);
    });

    it('explains every locked chip with the re-verify hint, whatever the balance state', () => {
      const items = welfareMenuItems(manager, overview({ ...blocked, isManager: true, balanceReady: false }));

      for (const label of ['사용내역', '알림', '취합', '관리자 설정']) {
        expect(byLabel(items, label)).toMatchObject({ disabled: true, lockReason: 'blocked', hint: NEEDS_REVERIFY_NOTICE });
      }
    });

    it('puts the alert mark on 계정 and on the top-level chip', () => {
      expect(byLabel(welfareMenuItems(member, overview(blocked)), '계정').badge).toMatchObject({ kind: 'auth' });
      expect(topChip(member, overview(blocked)).badge).toMatchObject({ kind: 'auth' });
    });
  });

  describe('badges', () => {
    const badgeOf = (label: string, badges: Partial<WelfareOverviewDto['badges']>): MenuBadge | null =>
      byLabel(welfareMenuItems(manager, overview({ isManager: true, badges: { ...NO_BADGES, ...badges } })), label).badge;

    it('marks 계정 when the account was never verified', () => {
      expect(badgeOf('계정', { account: true })).toMatchObject({ kind: 'auth' });
      expect(badgeOf('계정', {})).toBeNull();
    });

    it('marks 사용내역 for new transactions or an unsigned capture', () => {
      expect(badgeOf('사용내역', { transactions: true })).toMatchObject({ kind: 'alert' });
      expect(badgeOf('사용내역', { capture: true })).toMatchObject({ kind: 'alert' });
      expect(badgeOf('사용내역', { account: true, members: true })).toBeNull();
    });

    it('marks 관리자 설정 when a verified member has no previous balance', () => {
      expect(badgeOf('관리자 설정', { members: true })).toMatchObject({ kind: 'alert' });
      expect(badgeOf('관리자 설정', { transactions: true })).toBeNull();
    });

    it('never marks 알림, 취합 or 뒤로 가기', () => {
      const all = { account: true, transactions: true, capture: true, members: true };

      for (const label of ['알림', '취합', '뒤로 가기']) expect(badgeOf(label, all)).toBeNull();
    });
  });
});

describe('menu levels', () => {
  it('shows the sub-menu at the welfare level for a user in a team', () => {
    const items = menuItems({ user: teamUser('member'), level: 'welfare', requestCount: 0, overview: overview() });

    expect(names(items)).toEqual(['사용내역', '알림', '계정', '뒤로 가기']);
  });

  it('falls back to the top level when the user has no team or is logged out', () => {
    expect(effectiveLevel('welfare', solo)).toBe('main');
    expect(effectiveLevel('welfare', null)).toBe('main');
    expect(effectiveLevel('welfare', teamUser('member'))).toBe('welfare');
    expect(menuItems({ user: solo, level: 'welfare', requestCount: 0, overview: null })[0]?.id).toBe('welfare');
    expect(menuItems({ user: null, level: 'welfare', requestCount: 0, overview: null })[0]?.id).toBe('login');
  });
});

describe('menuStep', () => {
  const main = menuItemsForUser(teamUser('member'));
  const sub = welfareMenuItems(teamUser('member'), overview());

  it('switches level without closing for the sub-menu chip and for 뒤로 가기', () => {
    expect(menuStep(byLabel(main, '복리후생비'))).toEqual({ kind: 'level', level: 'welfare' });
    expect(menuStep(byLabel(sub, '뒤로 가기'))).toEqual({ kind: 'level', level: 'main' });
  });

  it('closes the menu and runs the action for everything else', () => {
    expect(menuStep(byLabel(sub, '계정'))).toEqual({ kind: 'close', action: { kind: 'panel', route: 'welfare-account' } });
    expect(menuStep(byLabel(main, '숨기기'))).toEqual({ kind: 'close', action: { kind: 'hide' } });
  });

  it('does nothing for a disabled chip', () => {
    const locked = welfareMenuItems(teamUser('member'), overview({ balanceReady: false }));

    expect(menuStep(byLabel(menuItemsForUser(solo), '복리후생비'))).toEqual({
      kind: 'say',
      itemId: WELFARE_MENU_ID,
      reason: 'no-team',
    });
    expect(menuStep(byLabel(locked, '알림'))).toMatchObject({ kind: 'say', itemId: 'welfare-alarms' });
  });
});

describe('isTeamAdmin', () => {
  it('is true only for a team admin', () => {
    expect(isTeamAdmin(teamUser('admin'))).toBe(true);
    expect(isTeamAdmin(teamUser('member'))).toBe(false);
    expect(isTeamAdmin(solo)).toBe(false);
    expect(isTeamAdmin(null)).toBe(false);
  });
});

describe('asana menu', () => {
  const main = (asana: 'none' | 'verified' | 'invalid' | null, user: UserDto = solo): MenuItem =>
    byLabel(menuItems({ user, level: 'main', requestCount: 0, overview: null, asana }), '아사나');

  it('opens a sub-menu from the main menu, with or without a team', () => {
    expect(main('verified').action).toEqual({ kind: 'submenu', level: 'asana' });
    expect(main('verified').disabled).toBe(false);
    expect(main('none', teamUser('member')).disabled).toBe(false);
  });

  it('lists room booking, account and back', () => {
    expect(names(asanaMenuItems('verified'))).toEqual(['회의실 예약', '계정', '뒤로 가기']);
    expect(names(menuItems({ user: solo, level: 'asana', requestCount: 0, overview: null, asana: 'verified' }))).toEqual([
      '회의실 예약',
      '계정',
      '뒤로 가기',
    ]);
  });

  it('locks room booking until a token is registered, and says why', () => {
    const rooms = byLabel(asanaMenuItems('none'), '회의실 예약');

    expect(rooms.disabled).toBe(true);
    expect(menuStep(rooms)).toEqual({ kind: 'say', itemId: 'asana-rooms', reason: 'asana-no-account' });
    expect(byLabel(asanaMenuItems('none'), '계정').disabled).toBe(false);
  });

  it('asks for re-verification when the stored token stopped working', () => {
    expect(asanaLockReason('asana-rooms', 'invalid')).toBe('asana-reverify');
    expect(asanaLockReason('asana-account', 'invalid')).toBeNull();
  });

  it('keeps room booking locked while the status is unknown, without a badge', () => {
    expect(asanaLockReason('asana-rooms', null)).toBe('asana-checking');
    expect(main(null).badge).toBeNull();
    expect(byLabel(asanaMenuItems(null), '계정').badge).toBeNull();
  });

  it('marks the rooms chip and the asana chip when I newly attend a meeting', () => {
    const state = { user: solo, level: 'main', requestCount: 0, overview: null, asana: 'verified', asanaNews: 2 } as const;

    expect(byLabel(asanaMenuItems('verified', 2), '회의실 예약').badge).toEqual({ kind: 'alert', label: ASANA_NEWS_LABEL });
    expect(byLabel(asanaMenuItems('verified', 2), '계정').badge).toBeNull();
    expect(byLabel(menuItems(state), '아사나').badge).toEqual({ kind: 'alert', label: ASANA_NEWS_LABEL });
    expect(byLabel(menuItems({ ...state, level: 'asana' }), '회의실 예약').badge?.kind).toBe('alert');
  });

  it('shows no new-meeting mark without new meetings or before the account is verified', () => {
    expect(byLabel(asanaMenuItems('verified', 0), '회의실 예약').badge).toBeNull();
    expect(byLabel(asanaMenuItems('verified'), '회의실 예약').badge).toBeNull();
    expect(main('verified').badge).toBeNull();
    for (const status of ['none', 'invalid', null] as const) {
      expect(byLabel(asanaMenuItems(status, 2), '회의실 예약').badge).toBeNull();
    }
    // 재인증이 먼저다: 처음 메뉴의 느낌표는 계정 쪽 문구를 쓴다.
    const invalid = byLabel(
      menuItems({ user: solo, level: 'main', requestCount: 0, overview: null, asana: 'invalid', asanaNews: 2 }),
      '아사나',
    );
    expect(invalid.badge).toEqual({ kind: 'auth', label: '아사나 재인증이 필요합니다' });
  });

  it('marks the account chip and the asana chip with an alert until verified', () => {
    for (const status of ['none', 'invalid'] as const) {
      expect(byLabel(asanaMenuItems(status), '계정').badge?.kind).toBe('auth');
      expect(main(status).badge?.kind).toBe('auth');
    }
    expect(byLabel(asanaMenuItems('verified'), '계정').badge).toBeNull();
    expect(main('verified').badge).toBeNull();
    expect(byLabel(asanaMenuItems('verified'), '회의실 예약').disabled).toBe(false);
  });

  it('falls back to the main menu when logged out', () => {
    expect(effectiveLevel('asana', null)).toBe('main');
    expect(effectiveLevel('asana', solo)).toBe('asana');
  });
});

describe('mailplug menu', () => {
  const main = (mailplug: 'none' | 'verified' | 'expired' | null, user: UserDto = solo): MenuItem =>
    byLabel(menuItems({ user, level: 'main', requestCount: 0, overview: null, mailplug }), '메일플러그');

  it('opens a sub-menu from the main menu, with or without a team', () => {
    expect(main('verified').action).toEqual({ kind: 'submenu', level: 'mailplug' });
    expect(main('none', teamUser('member')).disabled).toBe(false);
  });

  it('lists leave, account and back', () => {
    expect(names(menuItems({ user: solo, level: 'mailplug', requestCount: 0, overview: null, mailplug: 'verified' }))).toEqual([
      '연차',
      '계정',
      '뒤로 가기',
    ]);
  });

  it('locks leave until logged in, and says why', () => {
    const leave = byLabel(mailplugMenuItems('none'), '연차');

    expect(leave.disabled).toBe(true);
    expect(menuStep(leave)).toEqual({ kind: 'say', itemId: 'mailplug-leave', reason: 'mailplug-no-account' });
    expect(byLabel(mailplugMenuItems('none'), '계정').disabled).toBe(false);
  });

  it('asks for re-verification when the login expired', () => {
    expect(mailplugLockReason('mailplug-leave', 'expired')).toBe('mailplug-reverify');
    expect(mailplugLockReason('mailplug-account', 'expired')).toBeNull();
  });

  it('keeps leave locked while the status is unknown, without a badge', () => {
    expect(mailplugLockReason('mailplug-leave', null)).toBe('mailplug-checking');
    expect(main(null).badge).toBeNull();
  });

  it('marks the account chip and the mailplug chip with an alert until logged in', () => {
    for (const status of ['none', 'expired'] as const) {
      expect(byLabel(mailplugMenuItems(status), '계정').badge).toEqual({ kind: 'auth', label: MAILPLUG_LOGIN_ALERT_LABEL });
      expect(main(status).badge?.kind).toBe('auth');
    }
    expect(main('verified').badge).toBeNull();
    expect(byLabel(mailplugMenuItems('verified'), '연차').disabled).toBe(false);
  });

  it('falls back to the main menu when logged out', () => {
    expect(effectiveLevel('mailplug', null)).toBe('main');
    expect(effectiveLevel('mailplug', solo)).toBe('mailplug');
  });
});

describe('assets menu', () => {
  const member = teamUser('member');
  const manager: UserDto = { ...member, team: member.team && { ...member.team, assetManager: true, parkingManager: false, weeklyReportManager: false } };
  const assets = (patch: Partial<AssetOverviewDto> = {}): AssetOverviewDto => ({
    isManager: false,
    managerNickname: '바기',
    collection: null,
    myStatus: null,
    confirmedAt: null,
    askedAgain: false,
    badge: false,
    ...patch,
  });
  const chip = (user: UserDto, data: AssetOverviewDto | null): MenuItem =>
    byLabel(menuItems({ user, level: 'main', requestCount: 0, overview: null, assets: data }), '자산');
  const children = (user: UserDto, data: AssetOverviewDto | null): readonly MenuItem[] =>
    menuItems({ user, level: 'assets', requestCount: 0, overview: null, assets: data });

  it('is a sub-menu chip with the box icon', () => {
    expect(chip(member, null)).toMatchObject({
      id: ASSETS_MENU_ID,
      icon: 'box',
      action: { kind: 'submenu', level: 'assets' },
      disabled: false,
      badge: null,
    });
    expect(ASSETS_MENU_ID).toBe('assets');
    expect(menuStep(chip(member, null))).toEqual({ kind: 'level', level: 'assets' });
  });

  it('is locked with the no-team reason for a user without a team', () => {
    expect(chip(solo, null)).toMatchObject({ disabled: true, lockReason: 'no-team', hint: NEEDS_TEAM_HINT, badge: null });
    expect(menuStep(chip(solo, null))).toEqual({ kind: 'say', itemId: 'assets', reason: 'no-team' });
    expect(effectiveLevel('assets', solo)).toBe('main');
    expect(effectiveLevel('assets', null)).toBe('main');
    expect(effectiveLevel('assets', member)).toBe('assets');
  });

  it('shows the alert mark on the chip and on 현황 only while there is something to sign', () => {
    const mark = { kind: 'alert', label: ASSETS_ALERT_LABEL };

    expect(chip(member, assets({ badge: true })).badge).toEqual(mark);
    expect(chip(member, assets({ badge: false })).badge).toBeNull();
    expect(chip(solo, assets({ badge: true })).badge).toBeNull();
    expect(byLabel(children(member, assets({ badge: true })), '현황').badge).toEqual(mark);
    expect(byLabel(children(member, assets()), '현황').badge).toBeNull();
  });

  it('gives a member 현황 only, and the asset manager 취합 and 관리자 설정 as well', () => {
    expect(names(assetsMenuItems(member, null))).toEqual(['현황', '뒤로 가기']);
    expect(names(assetsMenuItems(manager, null))).toEqual(['현황', '취합', '관리자 설정', '뒤로 가기']);
    expect(assetsMenuItems(manager, assets({ badge: true })).map((item) => item.badge !== null)).toEqual([
      true,
      false,
      false,
      false,
    ]);
  });

  it('opens each screen by its route, with the welfare icons', () => {
    expect(assetsMenuItems(manager, null).slice(0, 3).map((item) => [item.icon, item.action])).toEqual([
      ['list', { kind: 'panel', route: 'assets-status' }],
      ['down', { kind: 'panel', route: 'assets-download' }],
      ['gear', { kind: 'panel', route: 'assets-admin' }],
    ]);
    for (const route of ['assets-status', 'assets-download', 'assets-admin']) expect(PANEL_ROUTES).toContain(route);
    expect(PANEL_ROUTES).not.toContain('assets');
  });
});

describe('hasMenuAlert (the mark on the character while the menu is folded)', () => {
  const base = { level: 'main', requestCount: 0, overview: null, asana: 'verified', mailplug: 'verified' } as const;

  it('is on for an alert on any chip of the first menu, whatever level is open', () => {
    const member = teamUser('member');
    expect(hasMenuAlert({ ...base, user: member })).toBe(false);
    expect(hasMenuAlert({ ...base, user: member, asanaNews: 1 })).toBe(true);
    expect(hasMenuAlert({ ...base, user: member, asanaNews: 1, level: 'team' })).toBe(true);
    expect(hasMenuAlert({ ...base, user: teamUser('admin'), requestCount: 2 })).toBe(true);
  });

  it('ignores the lock marks: not verified, not logged in, no team', () => {
    expect(hasMenuAlert({ ...base, user: solo })).toBe(false);
    expect(hasMenuAlert({ ...base, user: teamUser('member'), asana: 'invalid', mailplug: 'expired' })).toBe(false);
    expect(hasMenuAlert({ ...base, user: null })).toBe(false);
  });

  it('ignores an alert on a chip the user has hidden', () => {
    const state = { ...base, user: teamUser('member'), asanaNews: 1 };
    expect(hasMenuAlert({ ...state, prefs: { hidden: ['asana'], order: [] } })).toBe(false);
  });
});
