import type { AssetOverviewDto, TeamSpaceOverviewDto, UserDto, WelfareOverviewDto } from '@deeri/shared';
import { describe, expect, it } from 'vitest';
import type { MenuPrefs } from '../../common/menu-prefs';
import {
  ASANA_MENU_ID,
  customMenuItems,
  fixedMenuItems,
  menuItems,
  TEAM_MENU_ID,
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
  },
};

const admin: UserDto = { ...member, team: member.team && { ...member.team, role: 'admin' } };

const ASSETS_ID = 'assets';
const PARKING_ID = 'parking';
const CUSTOM_IDS = [WELFARE_MENU_ID, ASANA_MENU_ID, 'mailplug', ASSETS_ID, PARKING_ID, TEAM_MENU_ID];
const FIXED_IDS = ['profile', 'logout', 'hide'];
const ALL_HIDDEN: MenuPrefs = { order: [], hidden: CUSTOM_IDS };

const welfareOverview = (transactions: boolean): WelfareOverviewDto => ({
  accountStatus: 'verified',
  isManager: false,
  balanceReady: true,
  badges: { account: false, transactions, capture: false, members: false },
});

const teamSpace = (unreadPosts: number): TeamSpaceOverviewDto => ({
  board: { unreadPosts, newCommentPosts: 0 },
  schedule: { newEntries: 0 },
});

const ids = (state: Partial<MenuState> & { user: UserDto | null }): string[] =>
  menuItems({ level: 'main', requestCount: 0, overview: null, ...state }).map((item) => item.id);

describe('the chips a user can arrange', () => {
  it('are every first-level chip except 내 정보, 로그아웃 and 숨기기', () => {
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
    const prefs: MenuPrefs = { order: [TEAM_MENU_ID, PARKING_ID, ASSETS_ID, WELFARE_MENU_ID, ASANA_MENU_ID, 'mailplug'], hidden: [] };
    expect(ids({ user: member, prefs })).toEqual([...prefs.order, ...FIXED_IDS]);
  });

  it('leaves out hidden chips, down to only the fixed ones', () => {
    expect(ids({ user: member, prefs: { order: [], hidden: [ASANA_MENU_ID, 'mailplug'] } })).toEqual([
      WELFARE_MENU_ID,
      ASSETS_ID,
      PARKING_ID,
      TEAM_MENU_ID,
      ...FIXED_IDS,
    ]);
    expect(ids({ user: member, prefs: ALL_HIDDEN, asana: 'verified' })).toEqual(FIXED_IDS);
  });

  it('never hides or moves the fixed chips, whatever the prefs say', () => {
    const prefs: MenuPrefs = { order: ['hide', 'logout', 'profile'], hidden: FIXED_IDS };
    expect(ids({ user: member, prefs })).toEqual([...CUSTOM_IDS, ...FIXED_IDS]);
  });

  it('does not touch the logged-out menu or the sub-menus', () => {
    expect(ids({ user: null, prefs: ALL_HIDDEN })).toEqual(['login', 'signup', 'hide']);
    expect(ids({ user: member, level: 'team', prefs: ALL_HIDDEN })).toEqual(['team', 'team-board', 'team-schedule', 'back']);
  });
});

describe('a hidden chip with something to check', () => {
  it('comes back while 복리후생비 has an alert and leaves again afterwards', () => {
    expect(ids({ user: member, prefs: ALL_HIDDEN, overview: welfareOverview(true) })).toEqual([
      WELFARE_MENU_ID,
      ...FIXED_IDS,
    ]);
    expect(ids({ user: member, prefs: ALL_HIDDEN, overview: welfareOverview(false) })).toEqual(FIXED_IDS);
  });

  it('comes back while an asset signature is due', () => {
    const due = { badge: true } as AssetOverviewDto;
    expect(ids({ user: member, prefs: ALL_HIDDEN, assets: due })).toEqual([ASSETS_ID, ...FIXED_IDS]);
  });

  it('comes back for team news and for join requests waiting on an admin', () => {
    expect(ids({ user: member, prefs: ALL_HIDDEN, teamSpace: teamSpace(1) })).toEqual([TEAM_MENU_ID, ...FIXED_IDS]);
    expect(ids({ user: admin, prefs: ALL_HIDDEN, requestCount: 2 })).toEqual([TEAM_MENU_ID, ...FIXED_IDS]);
  });

  it('comes back when the asana token needs re-verifying', () => {
    expect(ids({ user: member, prefs: ALL_HIDDEN, asana: 'invalid' })).toEqual([ASANA_MENU_ID, ...FIXED_IDS]);
  });

  it('keeps its saved place when it comes back', () => {
    const prefs: MenuPrefs = { order: [ASANA_MENU_ID, ASSETS_ID, WELFARE_MENU_ID], hidden: [ASSETS_ID] };
    const due = { badge: true } as AssetOverviewDto;
    expect(ids({ user: member, prefs, assets: due }).slice(0, 3)).toEqual([ASANA_MENU_ID, ASSETS_ID, WELFARE_MENU_ID]);
  });
});

describe('a hidden chip that only invites you to start using it', () => {
  it('stays hidden for an unregistered asana account', () => {
    expect(ids({ user: member, prefs: ALL_HIDDEN, asana: 'none' })).toEqual(FIXED_IDS);
    expect(ids({ user: member, prefs: ALL_HIDDEN, asana: null })).toEqual(FIXED_IDS);
  });

  it('stays hidden for someone without a team', () => {
    expect(ids({ user: solo, prefs: ALL_HIDDEN, asana: 'verified' })).toEqual(FIXED_IDS);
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
