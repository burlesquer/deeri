import type { AssetOverviewDto, TeamSpaceOverviewDto, UserDto, WeeklyReportOverviewDto, WelfareOverviewDto } from '@deeri/shared';
import { describe, expect, it } from 'vitest';
import { DEFAULT_MENU_PREFS, moveMenu, setMenuHidden, type MenuPrefs } from '../../common/menu-prefs';
import {
  ASANA_MENU_ID,
  customMenuItems,
  fixedMenuItems,
  menuItems,
  TEAM_MENU_ID,
  WEEKLY_REPORT_MENU_ID,
  WELFARE_MENU_ID,
  type MenuState,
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

const member: UserDto = {
  ...solo,
  team: {
    id: 't1',
    department: '보안연구소',
    name: '디자인팀',
    code: 'ABC234',
    role: 'member',
    welfareManager: false,
    assetManager: false,
    parkingManager: false,
    weeklyReportManager: false,
  },
};

const admin: UserDto = { ...member, team: member.team && { ...member.team, role: 'admin' } };

const ASSETS_ID = 'assets';
const PARKING_ID = 'parking';
const CUSTOM_IDS = [WELFARE_MENU_ID, ASANA_MENU_ID, 'mailplug', ASSETS_ID, PARKING_ID, WEEKLY_REPORT_MENU_ID, TEAM_MENU_ID];
const FIXED_IDS = ['profile', 'hide'];
const ALL_HIDDEN: MenuPrefs = { order: [], hidden: CUSTOM_IDS };

const welfareOverview = (transactions: boolean): WelfareOverviewDto => ({
  accountStatus: 'verified',
  isManager: false,
  balanceReady: true,
  badges: { account: false, transactions, capture: false, members: false },
  captureMonth: null,
});

const teamSpace = (unreadPosts: number): TeamSpaceOverviewDto => ({
  board: { unreadPosts, newCommentPosts: 0 },
  schedule: { newEntries: 0 },
});

const ids = (state: Partial<MenuState> & { user: UserDto | null }): string[] =>
  menuItems({ level: 'main', requestCount: 0, overview: null, ...state }).map((item) => item.id);

describe('the chips a user can arrange', () => {
  it('are every first-level chip except 내 정보 and 숨기기', () => {
    expect(customMenuItems(member).map((item) => item.id)).toEqual(CUSTOM_IDS);
    expect(fixedMenuItems().map((item) => item.id)).toEqual(FIXED_IDS);
  });
});

describe('the first menu with prefs', () => {
  it('shows everything in the default order without prefs', () => {
    expect(ids({ user: member })).toEqual([...CUSTOM_IDS, ...FIXED_IDS]);
    expect(ids({ user: member, prefs: null })).toEqual([...CUSTOM_IDS, ...FIXED_IDS]);
  });

  it('follows the saved order and keeps the fixed chips last', () => {
    const prefs: MenuPrefs = { order: [TEAM_MENU_ID, WEEKLY_REPORT_MENU_ID, PARKING_ID, ASSETS_ID, WELFARE_MENU_ID, ASANA_MENU_ID, 'mailplug'], hidden: [] };
    expect(ids({ user: member, prefs })).toEqual([...prefs.order, ...FIXED_IDS]);
  });

  it('leaves out hidden chips, down to only the fixed ones', () => {
    expect(ids({ user: member, prefs: { order: [], hidden: [ASANA_MENU_ID, 'mailplug'] } })).toEqual([
      WELFARE_MENU_ID,
      ASSETS_ID,
      PARKING_ID,
      WEEKLY_REPORT_MENU_ID,
      TEAM_MENU_ID,
      ...FIXED_IDS,
    ]);
    expect(ids({ user: member, prefs: ALL_HIDDEN, asana: 'verified' })).toEqual(FIXED_IDS);
  });

  it('never hides or moves the fixed chips, whatever the prefs say', () => {
    const prefs: MenuPrefs = { order: ['hide', 'profile'], hidden: FIXED_IDS };
    expect(ids({ user: member, prefs })).toEqual([...CUSTOM_IDS, ...FIXED_IDS]);
  });

  it('does not touch the logged-out menu or the sub-menus', () => {
    expect(ids({ user: null, prefs: ALL_HIDDEN })).toEqual(['login', 'signup', 'hide']);
    expect(ids({ user: member, level: 'team', prefs: ALL_HIDDEN })).toEqual(['team', 'team-board', 'team-schedule', 'back']);
  });
});

describe('the 주간보고서 chip in the menu settings', () => {
  const chips = customMenuItems(member);
  const shown = (prefs: MenuPrefs): string[] => ids({ user: member, prefs });

  it('is listed with its name, and can be turned off and on again', () => {
    expect(chips.find((item) => item.id === WEEKLY_REPORT_MENU_ID)).toMatchObject({ label: '주간보고서', icon: 'report' });

    const off = setMenuHidden(chips, DEFAULT_MENU_PREFS, WEEKLY_REPORT_MENU_ID, true);
    expect(shown(off)).toEqual([...CUSTOM_IDS.filter((id) => id !== WEEKLY_REPORT_MENU_ID), ...FIXED_IDS]);

    const on = setMenuHidden(chips, off, WEEKLY_REPORT_MENU_ID, false);
    expect(shown(on)).toEqual([...CUSTOM_IDS, ...FIXED_IDS]);
  });

  it('can be moved up and down', () => {
    const up = moveMenu(chips, DEFAULT_MENU_PREFS, WEEKLY_REPORT_MENU_ID, -1);
    expect(shown(up).slice(4, 7)).toEqual([WEEKLY_REPORT_MENU_ID, PARKING_ID, TEAM_MENU_ID]);
  });

  it('can be turned off without a team too, and stays off', () => {
    const off = setMenuHidden(customMenuItems(solo), DEFAULT_MENU_PREFS, WEEKLY_REPORT_MENU_ID, true);
    expect(ids({ user: solo, prefs: off })).not.toContain(WEEKLY_REPORT_MENU_ID);
  });

  it('sits between 주차 and 팀, also for someone who saved an order before it existed', () => {
    expect(shown(DEFAULT_MENU_PREFS).slice(-5, -2)).toEqual([PARKING_ID, WEEKLY_REPORT_MENU_ID, TEAM_MENU_ID]);
    const before: MenuPrefs = { order: CUSTOM_IDS.filter((id) => id !== WEEKLY_REPORT_MENU_ID), hidden: [ASANA_MENU_ID] };
    expect(shown(before).slice(-5, -2)).toEqual([PARKING_ID, WEEKLY_REPORT_MENU_ID, TEAM_MENU_ID]);
    expect(shown(before)).not.toContain(ASANA_MENU_ID);
  });
});

describe('a hidden chip with something to check', () => {
  const due = { badge: true };

  it.each<[string, Partial<MenuState> & { user: UserDto }]>([
    ['복리후생비 has an alert', { user: member, overview: welfareOverview(true) }],
    ['an asset signature is due', { user: member, assets: due as AssetOverviewDto }],
    ['a weekly report is due', { user: member, weeklyReport: due as WeeklyReportOverviewDto }],
    ['the team has news', { user: member, teamSpace: teamSpace(1) }],
    ['join requests wait on an admin', { user: admin, requestCount: 2 }],
    ['the asana token needs re-verifying', { user: member, asana: 'invalid' }],
    ['there is a new asana meeting', { user: member, asana: 'verified', asanaNews: 1 }],
    ['the mailplug login expired', { user: member, mailplug: 'expired' }],
    ['there is no team yet', { user: solo }],
  ])('stays hidden when %s', (_case, state) => {
    // 숨기지 않았으면 배지가 붙는 상태여야 뜻이 있는 검사다.
    const visible = menuItems({ level: 'main', requestCount: 0, overview: null, ...state });
    expect(visible.some((item) => CUSTOM_IDS.includes(item.id) && item.badge)).toBe(true);
    expect(ids({ ...state, prefs: ALL_HIDDEN })).toEqual(FIXED_IDS);
  });
});

describe('운영 chip and the 내 정보 badge', () => {
  const operator: UserDto = { ...member, operator: true };

  it('shows 운영 to the operator only, fixed just above 내 정보, even with every chip hidden', () => {
    expect(ids({ user: operator, prefs: ALL_HIDDEN, asana: 'verified' })).toEqual(['operator', ...FIXED_IDS]);
    expect(ids({ user: member }).includes('operator')).toBe(false);
    expect(fixedMenuItems(operator)[0]).toMatchObject({ label: '운영', action: { kind: 'panel', route: 'operator' } });
  });

  it('marks 내 정보 when a notice or a reply is unread', () => {
    const profileBadge = (support: { unreadNotices: number; unreadReplies: number } | null) =>
      menuItems({ user: member, level: 'main', requestCount: 0, overview: null, support }).find((item) => item.id === 'profile')?.badge ?? null;

    expect(profileBadge(null)).toBeNull();
    expect(profileBadge({ unreadNotices: 0, unreadReplies: 0 })).toBeNull();
    expect(profileBadge({ unreadNotices: 1, unreadReplies: 0 })).toMatchObject({ kind: 'alert' });
    expect(profileBadge({ unreadNotices: 0, unreadReplies: 1 })).toMatchObject({ kind: 'alert' });
  });
});
