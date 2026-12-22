import type {
  AssetOverviewDto,
  ParkingOverviewDto,
  SupportOverviewDto,
  TeamSpaceOverviewDto,
  UserDto,
  WeeklyReportOverviewDto,
  WelfareOverviewDto,
} from '@deeri/shared';
import type { AsanaStatus } from '../../common/asana';
import { ASANA_ACCOUNT_ROUTE } from '../../common/asana-access';
import { assetAccess } from '../../common/assets-access';
import type { MailplugStatus } from '../../common/mailplug';
import { MAILPLUG_ACCOUNT_ROUTE } from '../../common/mailplug-access';
import { PARKING_ACCOUNT_ROUTE } from '../../common/parking-access';
import { arrangeMenu, DEFAULT_MENU_PREFS, type MenuPrefs } from '../../common/menu-prefs';
import type { AsanaRoute, MailplugRoute, PanelRoute, ParkingRoute, WelfareRoute } from '../../common/routes';
import { hasSupportNews } from '../../common/support';
import { requestBadge } from '../../common/team-rules';
import { weeklyReportAccess } from '../../common/weekly-report-access';
import {
  isWelfareBalanceRoute,
  WELFARE_ACCOUNT_ROUTE,
  welfareAccess,
  type WelfareAccess,
} from '../../common/welfare-access';
import { FEATURES } from '../panel/features/registry';
import type { IconName } from '../shared/sprite/icons';
import { lockHint, type LockReason } from './lock-reason';

export { CHECKING_HINT, NEEDS_TEAM_HINT, NEEDS_TEAM_SPACE_HINT } from './lock-reason';

/** 메뉴의 단계. 복리후생비, 아사나, 메일플러그, 자산, 주차, 주간보고서, 팀을 누르면 칩 목록이 하위 메뉴로 바뀐다. */
export type MenuLevel = 'main' | 'welfare' | 'asana' | 'mailplug' | 'assets' | 'parking' | 'weeklyReport' | 'team';

export type MenuAction =
  | { kind: 'panel'; route: PanelRoute }
  | { kind: 'hide' }
  /** 칩 목록을 하위 메뉴로 바꾼다. 패널은 열지 않는다. */
  | { kind: 'submenu'; level: Exclude<MenuLevel, 'main'> }
  /** 처음 메뉴로 돌아간다. */
  | { kind: 'back' };

/**
 * 칩에 붙는 표시는 두 가지뿐이다. 한 칩에는 하나만 붙고, 겹치면 자물쇠가 먼저다.
 * 메뉴를 접어 둔 동안 캐릭터 위에 뜨는 것은 느낌표뿐이다(hasMenuAlert).
 */
export type MenuBadge =
  /** 자물쇠: 인증하거나 팀에 들어가야 이 기능을 쓸 수 있다. */
  | { kind: 'auth'; label: string }
  /** 느낌표: 들어가면 할 일, 새 소식, 승인을 기다리는 것이 있다. */
  | { kind: 'alert'; label: string };

export interface MenuItem {
  id: string;
  label: string;
  icon: IconName;
  action: MenuAction;
  /** 지금은 쓸 수 없다: 점선 테두리로 보이고, 누르면 캐릭터가 이유를 말한다. */
  disabled: boolean;
  /** 쓸 수 없는 이유. 쓸 수 있으면 null. 설명(hint)과 말풍선의 말이 모두 여기서 나온다. */
  lockReason: LockReason | null;
  /** 이유를 격식체로 풀어 쓴 설명(title, 화면 읽기용). 쓸 수 있으면 null */
  hint: string | null;
  badge: MenuBadge | null;
}

export interface MenuState {
  user: UserDto | null;
  level: MenuLevel;
  /** 내가 관리자인 팀에서 승인을 기다리는 가입 요청 수 */
  requestCount: number;
  /** 복후비 요약. 아직 못 받았거나 팀이 없으면 null */
  overview: WelfareOverviewDto | null;
  /** 이 PC의 아사나 계정 상태. 아직 못 받았으면 null(또는 생략) */
  asana?: AsanaStatus | null;
  /** 새로 참석하게 된 아사나 회의의 수. 아직 못 받았으면 0(또는 생략) */
  asanaNews?: number;
  /** 이 PC의 메일플러그 계정 상태. 아직 못 받았으면 null(또는 생략) */
  mailplug?: MailplugStatus | null;
  /** 팀 자산 요약. 아직 못 받았거나 팀이 없으면 null(또는 생략) */
  assets?: AssetOverviewDto | null;
  /** 주차 요약. 아직 못 받았거나 팀이 없으면 null(또는 생략) */
  parking?: ParkingOverviewDto | null;
  /** 주간보고서 요약. 아직 못 받았거나 팀이 없으면 null(또는 생략) */
  weeklyReport?: WeeklyReportOverviewDto | null;
  /** 팀 게시판·일정 요약. 아직 못 받았거나 팀이 없으면 null(또는 생략) */
  teamSpace?: TeamSpaceOverviewDto | null;
  /** 안 읽은 공지와 새 답글의 수. 아직 못 받았으면 null(또는 생략) */
  support?: SupportOverviewDto | null;
  /** 처음 메뉴 개인화(숨김, 순서). 아직 못 받았으면 null(또는 생략): 기본 순서로 모두 보인다. */
  prefs?: MenuPrefs | null;
}

export const WELFARE_MENU_ID = 'welfare';
export const ASANA_MENU_ID = 'asana';
/** 예전의 '준비 중' 칩과 같은 id다: 저장해 둔 메뉴 순서와 숨김이 그대로 통한다. */
export const MAILPLUG_MENU_ID = 'mailplug';
export const ASSETS_MENU_ID = 'assets';
export const PARKING_MENU_ID = 'parking';
export const WEEKLY_REPORT_MENU_ID = 'weekly-report';
/** 처음 메뉴의 팀 칩. (그 아래 팀원 칩의 id는 화면 이름 'team'이다) */
export const TEAM_MENU_ID = 'team-menu';

const item = (id: string, label: string, icon: IconName, action: MenuAction): MenuItem => ({
  id,
  label,
  icon,
  action,
  disabled: false,
  lockReason: null,
  hint: null,
  badge: null,
});

/** 칩을 잠근다: 잠금 여부와 설명은 언제나 이유에서 나온다. */
const locked = (entry: MenuItem, reason: LockReason | null): MenuItem => ({
  ...entry,
  disabled: reason !== null,
  lockReason: reason,
  hint: reason === null ? null : lockHint(reason),
});

const panelItem = (route: PanelRoute, label: string, icon: IconName): MenuItem =>
  item(route, label, icon, { kind: 'panel', route });

const alert = (on: boolean, label: string): MenuBadge | null => (on ? { kind: 'alert', label } : null);
const auth = (on: boolean, label: string): MenuBadge | null => (on ? { kind: 'auth', label } : null);
/** 처음 메뉴의 칩이 하위 메뉴를 따라간다: 자물쇠가 하나라도 있으면 그 자물쇠, 아니면 느낌표가 있을 때 느낌표 */
const rollUp = (children: readonly MenuItem[], alertLabel: string): MenuBadge | null =>
  children.find((child) => child.badge?.kind === 'auth')?.badge ?? alert(children.some((child) => child.badge !== null), alertLabel);

/** 펫을 재워 화면에서 치운다. 로그인 여부와 상관없이 항상 맨 끝에 온다. */
const HIDE_ITEM: MenuItem = item('hide', '숨기기', 'sleep', { kind: 'hide' });
const BACK_ITEM: MenuItem = item('back', '뒤로 가기', 'prev', { kind: 'back' });

const LOGGED_OUT_ITEMS: readonly MenuItem[] = [
  panelItem('login', '로그인', 'key'),
  panelItem('signup', '회원가입', 'plus'),
  HIDE_ITEM,
];

/**
 * 하위 메뉴 칩이 잠긴 이유. 열 수 있으면 null. (메인 프로세스와 패널 라우터의 resolveWelfareRoute와 같은 규칙이다.)
 * 잠긴 계정(재인증 필요)과 인증 전에는 계정만 열리고, 전월 잔액이 없으면 사용내역·알림이 잠긴다. 취합과 관리자 설정은 잔액과 상관없다.
 */
export function welfareLockReason(route: WelfareRoute, access: WelfareAccess): LockReason | null {
  if (route === WELFARE_ACCOUNT_ROUTE) return null;
  if (access.blocked) return 'blocked';
  if (access.verified === null) return 'checking';
  if (!access.verified) return 'not-verified';
  if (isWelfareBalanceRoute(route) && access.balanceReady === false) {
    // 복후비 관리자는 자기 잔액을 직접 넣는다.
    return access.isManager ? 'own-balance-missing' : 'balance-missing';
  }
  return null;
}

const welfareItem = (
  route: WelfareRoute,
  label: string,
  icon: IconName,
  access: WelfareAccess,
  badge: MenuBadge | null,
): MenuItem => ({ ...locked(panelItem(route, label, icon), welfareLockReason(route, access)), badge });

/** 복리후생비 하위 메뉴: 사용내역, 알림, 계정, (복후비 관리자만) 취합, 관리자 설정, 뒤로 가기 */
export function welfareMenuItems(user: UserDto | null, overview: WelfareOverviewDto | null): readonly MenuItem[] {
  const access = welfareAccess(user, overview);
  const badges = overview?.badges;
  return [
    welfareItem(
      'welfare-usage',
      '사용내역',
      'list',
      access,
      alert(Boolean(badges?.transactions || badges?.capture), '확인할 내역이 있습니다'),
    ),
    welfareItem('welfare-alarms', '알림', 'bell', access, null),
    welfareItem('welfare-account', '계정', 'key', access, auth(Boolean(badges?.account), '우리카드 인증이 필요합니다')),
    ...(access.isManager
      ? [
          welfareItem('welfare-download', '취합', 'down', access, null),
          welfareItem(
            'welfare-admin',
            '관리자 설정',
            'gear',
            access,
            alert(Boolean(badges?.members), '전월 잔액을 입력하지 않은 팀원이 있습니다'),
          ),
        ]
      : []),
    BACK_ITEM,
  ];
}

/** 처음 메뉴의 복리후생비 칩: 팀이 없으면 잠기고, 하위 메뉴에 표시가 하나라도 있으면 여기에도 붙는다(인증이 먼저). */
function welfareEntry(user: UserDto, overview: WelfareOverviewDto | null): MenuItem {
  const entry = item(WELFARE_MENU_ID, '복리후생비', 'coin', { kind: 'submenu', level: 'welfare' });
  if (!user.team) return locked(entry, 'no-team');
  return { ...entry, badge: rollUp(welfareMenuItems(user, overview), '복리후생비에 확인할 것이 있습니다') };
}

/** 아사나 하위 메뉴 칩이 잠긴 이유. 토큰이 없거나 막혔으면 계정만 열린다. (resolveAsanaRoute와 같은 규칙) */
export function asanaLockReason(route: AsanaRoute, status: AsanaStatus | null): LockReason | null {
  if (route === ASANA_ACCOUNT_ROUTE || status === 'verified') return null;
  if (status === null) return 'asana-checking';
  return status === 'invalid' ? 'asana-reverify' : 'asana-no-account';
}

const asanaAccountBadge = (status: AsanaStatus | null): MenuBadge | null =>
  auth(status === 'none' || status === 'invalid', status === 'invalid' ? '아사나 재인증이 필요합니다' : '아사나 계정을 등록해 주세요');

export const ASANA_NEWS_LABEL = '새로 참석하게 된 회의가 있습니다';

/** 새로 참석하게 된 회의의 느낌표. 인증된 계정에만 붙는다: 잠긴 칩에는 붙이지 않는다. */
const asanaNewsBadge = (status: AsanaStatus | null, newMeetings: number): MenuBadge | null =>
  alert(status === 'verified' && newMeetings > 0, ASANA_NEWS_LABEL);

/** 아사나 하위 메뉴: 회의실 예약, 계정, 뒤로 가기 */
export function asanaMenuItems(status: AsanaStatus | null, newMeetings = 0): readonly MenuItem[] {
  return [
    {
      ...locked(panelItem('asana-rooms', '회의실 예약', 'cal'), asanaLockReason('asana-rooms', status)),
      badge: asanaNewsBadge(status, newMeetings),
    },
    { ...panelItem('asana-account', '계정', 'key'), badge: asanaAccountBadge(status) },
    BACK_ITEM,
  ];
}

/** 처음 메뉴의 아사나 칩: 팀과 상관없이 열리고, 계정이나 회의실 예약에 느낌표가 있으면 여기에도 붙는다. */
function asanaEntry(status: AsanaStatus | null, newMeetings: number): MenuItem {
  const entry = item(ASANA_MENU_ID, '아사나', 'list', { kind: 'submenu', level: 'asana' });
  return { ...entry, badge: asanaAccountBadge(status) ?? asanaNewsBadge(status, newMeetings) };
}

/** 메일플러그 하위 메뉴 칩이 잠긴 이유. 로그인 전이거나 풀렸으면 계정만 열린다. (resolveMailplugRoute와 같은 규칙) */
export function mailplugLockReason(route: MailplugRoute, status: MailplugStatus | null): LockReason | null {
  if (route === MAILPLUG_ACCOUNT_ROUTE || status === 'verified') return null;
  if (status === null) return 'mailplug-checking';
  return status === 'expired' ? 'mailplug-reverify' : 'mailplug-no-account';
}

export const MAILPLUG_LOGIN_ALERT_LABEL = '메일플러그 로그인이 필요합니다';
const mailplugAccountBadge = (status: MailplugStatus | null): MenuBadge | null =>
  auth(status === 'none' || status === 'expired', MAILPLUG_LOGIN_ALERT_LABEL);

/** 메일플러그 하위 메뉴: 연차, 계정, 뒤로 가기 */
export function mailplugMenuItems(status: MailplugStatus | null): readonly MenuItem[] {
  return [
    locked(panelItem('mailplug-leave', '연차', 'cal'), mailplugLockReason('mailplug-leave', status)),
    { ...panelItem('mailplug-account', '계정', 'key'), badge: mailplugAccountBadge(status) },
    BACK_ITEM,
  ];
}

/** 처음 메뉴의 메일플러그 칩: 팀과 상관없이 열리고, 계정에 느낌표가 있으면 여기에도 붙는다. */
function mailplugEntry(status: MailplugStatus | null): MenuItem {
  const entry = item(MAILPLUG_MENU_ID, '메일플러그', 'mail', { kind: 'submenu', level: 'mailplug' });
  return { ...entry, badge: mailplugAccountBadge(status) };
}

export const ASSETS_ALERT_LABEL = '자산 서명이 필요합니다';

/** 자산 하위 메뉴: 현황, (자산 관리자만) 취합, 관리자 설정, 뒤로 가기. 취합 중에 내가 서명 전이면 현황에 느낌표가 붙는다. */
export function assetsMenuItems(user: UserDto | null, overview: AssetOverviewDto | null): readonly MenuItem[] {
  const status = panelItem('assets-status', '현황', 'list');
  return [
    { ...status, badge: alert(overview?.badge === true, ASSETS_ALERT_LABEL) },
    ...(assetAccess(user).isManager
      ? [panelItem('assets-download', '취합', 'down'), panelItem('assets-admin', '관리자 설정', 'gear')]
      : []),
    BACK_ITEM,
  ];
}

/** 처음 메뉴의 자산 칩: 팀이 없으면 잠기고, 현황에 느낌표가 있으면 여기에도 붙는다. */
function assetsEntry(user: UserDto, overview: AssetOverviewDto | null): MenuItem {
  const entry = item(ASSETS_MENU_ID, '자산', 'box', { kind: 'submenu', level: 'assets' });
  if (!user.team) return locked(entry, 'no-team');
  return { ...entry, badge: alert(overview?.badge === true, ASSETS_ALERT_LABEL) };
}

/**
 * 주차 하위 메뉴 칩이 잠긴 이유. 아이파킹 계정이 인증돼 있어야 신청과 관리가 열린다. (resolveParkingRoute와 같은 규칙)
 * 인증은 주차 관리자만 할 수 있으므로, 팀원에게는 주차 관리자를 기다리라고 말한다.
 */
export function parkingLockReason(route: ParkingRoute, user: UserDto | null, overview: ParkingOverviewDto | null): LockReason | null {
  if (route === PARKING_ACCOUNT_ROUTE || overview?.account === 'verified') return null;
  if (overview === null) return 'parking-checking';
  if (!user?.team?.parkingManager) return 'parking-waits-manager';
  return overview.account === 'expired' ? 'parking-reverify' : 'parking-no-account';
}

export const PARKING_ACCOUNT_ALERT_LABEL = '주차 계정 인증이 필요합니다';
export const PARKING_RESULT_ALERT_LABEL = '처리된 주차 신청이 있습니다';
const PARKING_BADGE_MAX = 99;

/** 주차 관리자에게: 승인을 기다리는 신청이 있다. 몇 건인지는 읽는 말에만 담는다. */
function parkingPendingBadge(count: number): MenuBadge | null {
  if (count <= 0) return null;
  const text = count > PARKING_BADGE_MAX ? `${PARKING_BADGE_MAX}+` : String(count);
  return { kind: 'alert', label: `승인을 기다리는 주차 신청 ${text}건` };
}

const isParkingManager = (user: UserDto | null): boolean => user?.team?.parkingManager ?? false;
const parkingAccountBadge = (overview: ParkingOverviewDto | null): MenuBadge | null =>
  auth(overview !== null && overview.account !== 'verified', PARKING_ACCOUNT_ALERT_LABEL);
const parkingResultBadge = (overview: ParkingOverviewDto | null): MenuBadge | null =>
  alert((overview?.unseenCount ?? 0) > 0, PARKING_RESULT_ALERT_LABEL);

/**
 * 주차 하위 메뉴: 신청, 관리, (주차 관리자만) 계정, 뒤로 가기.
 * 신청에는 내 신청이 처리됐다는 느낌표가, 관리에는 (주차 관리자에게) 승인을 기다리는 신청이 있다는 느낌표가 붙는다.
 */
export function parkingMenuItems(user: UserDto | null, overview: ParkingOverviewDto | null): readonly MenuItem[] {
  const manager = isParkingManager(user);
  const lock = (route: ParkingRoute, label: string, icon: IconName, badge: MenuBadge | null): MenuItem => ({
    ...locked(panelItem(route, label, icon), parkingLockReason(route, user, overview)),
    badge,
  });
  return [
    lock('parking-apply', '신청', 'plus', parkingResultBadge(overview)),
    lock('parking-manage', '관리', 'list', manager ? parkingPendingBadge(overview?.pendingCount ?? 0) : null),
    ...(manager ? [{ ...panelItem('parking-account', '계정', 'key'), badge: parkingAccountBadge(overview) }] : []),
    BACK_ITEM,
  ];
}

/**
 * 처음 메뉴의 주차 칩: 팀이 없으면 잠긴다. 주차 관리자에게는 계정 인증이 필요하면 자물쇠, 아니면 기다리는 신청이 있을 때 느낌표가 붙고,
 * 그 밖에는 내 신청이 처리됐을 때 느낌표가 붙는다. (칩 하나에는 배지가 하나뿐이다.)
 */
function parkingEntry(user: UserDto, overview: ParkingOverviewDto | null): MenuItem {
  const entry = item(PARKING_MENU_ID, '주차', 'parking', { kind: 'submenu', level: 'parking' });
  if (!user.team) return locked(entry, 'no-team');
  const forManager = isParkingManager(user)
    ? (parkingAccountBadge(overview) ?? parkingPendingBadge(overview?.pendingCount ?? 0))
    : null;
  return { ...entry, badge: forManager ?? parkingResultBadge(overview) };
}

export const WEEKLY_REPORT_ALERT_LABEL = '주간보고서를 제출해 주세요';

/** 주간보고서 하위 메뉴: 작성, 현황, (주간보고서 관리자만) 취합, 관리자 설정, 뒤로 가기. 제출 알림을 받고 서명 전이면 작성에 느낌표가 붙는다. */
export function weeklyReportMenuItems(user: UserDto | null, overview: WeeklyReportOverviewDto | null): readonly MenuItem[] {
  return [
    {
      ...panelItem('weekly-report-write', '작성', 'pencil'),
      badge: alert(overview?.badge === true, WEEKLY_REPORT_ALERT_LABEL),
    },
    panelItem('weekly-report-status', '현황', 'list'),
    ...(weeklyReportAccess(user).isManager
      ? [panelItem('weekly-report-collect', '취합', 'down'), panelItem('weekly-report-admin', '관리자 설정', 'gear')]
      : []),
    BACK_ITEM,
  ];
}

/** 처음 메뉴의 주간보고서 칩: 팀이 없으면 잠기고, 작성에 느낌표가 있으면 여기에도 붙는다. */
function weeklyReportEntry(user: UserDto, overview: WeeklyReportOverviewDto | null): MenuItem {
  const entry = item(WEEKLY_REPORT_MENU_ID, '주간보고서', 'report', { kind: 'submenu', level: 'weeklyReport' });
  if (!user.team) return locked(entry, 'no-team');
  return { ...entry, badge: alert(overview?.badge === true, WEEKLY_REPORT_ALERT_LABEL) };
}

/** 관리자에게만, 승인을 기다리는 가입 요청이 있다는 느낌표를 팀원 칩(과 처음 메뉴의 팀 칩)에 붙인다. */
function teamBadge(user: UserDto, requestCount: number): MenuBadge | null {
  const text = isTeamAdmin(user) ? requestBadge(requestCount) : null;
  return text ? { kind: 'alert', label: `가입 요청 ${text}건` } : null;
}

export const TEAM_JOIN_ALERT_LABEL = '팀을 만들거나 들어가 주세요';
export const BOARD_ALERT_LABEL = '안 읽은 글이나 새 댓글이 있습니다';
export const SCHEDULE_ALERT_LABEL = '새 일정이 있습니다';
export const TEAM_NEWS_ALERT_LABEL = '팀에 새 글이나 새 일정이 있습니다';

const boardHasNews = (overview: TeamSpaceOverviewDto | null): boolean =>
  (overview?.board.unreadPosts ?? 0) + (overview?.board.newCommentPosts ?? 0) > 0;
const scheduleHasNews = (overview: TeamSpaceOverviewDto | null): boolean => (overview?.schedule.newEntries ?? 0) > 0;

/** 팀 게시판·일정 칩: 팀이 없으면 잠기고, 새 것이 있으면 느낌표가 붙는다. */
const teamSpaceItem = (route: PanelRoute, label: string, icon: IconName, inTeam: boolean, badge: MenuBadge | null) =>
  inTeam ? { ...panelItem(route, label, icon), badge } : locked(panelItem(route, label, icon), 'no-team-space');

/**
 * 팀 하위 메뉴: 팀원, 게시판, 일정, 뒤로 가기. 팀이 없어도 열린다: 팀원 칩에서 팀을 만들거나 들어간다.
 * 칩 하나에는 배지가 하나뿐이다.
 */
export function teamMenuItems(
  user: UserDto,
  requestCount: number,
  overview: TeamSpaceOverviewDto | null,
): readonly MenuItem[] {
  const inTeam = user.team !== null;
  // 팀을 나간 뒤에 남은 요약은 보지 않는다.
  const news = inTeam ? overview : null;
  const members = panelItem('team', '팀원', 'face');
  return [
    { ...members, badge: inTeam ? teamBadge(user, requestCount) : auth(true, TEAM_JOIN_ALERT_LABEL) },
    teamSpaceItem('team-board', '게시판', 'list', inTeam, alert(boardHasNews(news), BOARD_ALERT_LABEL)),
    teamSpaceItem('team-schedule', '일정', 'cal', inTeam, alert(scheduleHasNews(news), SCHEDULE_ALERT_LABEL)),
    BACK_ITEM,
  ];
}

/** 처음 메뉴의 팀 칩: 팀이 없으면 자물쇠, 새 글·새 일정이 있거나 (관리자에게) 가입 요청이 있으면 느낌표 */
function teamEntry(user: UserDto, requestCount: number, overview: TeamSpaceOverviewDto | null): MenuItem {
  const entry = item(TEAM_MENU_ID, '팀', 'flag', { kind: 'submenu', level: 'team' });
  if (!user.team) return { ...entry, badge: auth(true, TEAM_JOIN_ALERT_LABEL) };
  const news = boardHasNews(overview) || scheduleHasNews(overview);
  return { ...entry, badge: news ? alert(true, TEAM_NEWS_ALERT_LABEL) : teamBadge(user, requestCount) };
}

/** 사용자가 숨기거나 옮길 수 있는 칩들. 기본 순서다. 숨긴 칩은 배지가 붙어도 보이지 않는다. */
function customEntries(state: MenuState, user: UserDto): readonly MenuItem[] {
  return [
    welfareEntry(user, state.overview),
    asanaEntry(state.asana ?? null, state.asanaNews ?? 0),
    mailplugEntry(state.mailplug ?? null),
    ...FEATURES.map((feature) => panelItem(feature.id, feature.label, feature.icon)),
    assetsEntry(user, state.assets ?? null),
    parkingEntry(user, state.parking ?? null),
    weeklyReportEntry(user, state.weeklyReport ?? null),
    // 팀이 없는 사람도 여기(팀 → 팀원)서 팀에 들어가거나 새 팀을 만든다.
    teamEntry(user, state.requestCount, state.teamSpace ?? null),
  ];
}

/** 메뉴 설정 화면에 늘어놓을 칩들(이름과 그림). 기본 순서다. */
export function customMenuItems(user: UserDto): readonly MenuItem[] {
  return customEntries({ user, level: 'main', requestCount: 0, overview: null }, user);
}

export const OPERATOR_MENU_ID = 'operator';
export const SUPPORT_ALERT_LABEL = '새 공지나 새 답글이 있습니다';

/**
 * 내 정보와 숨기기는 숨기거나 옮길 수 없다: 메뉴 설정으로 돌아갈 길은 항상 맨 아래에 남는다.
 * 로그아웃은 메뉴에 없다: 내 정보 › 계정의 맨 아래에 있다.
 * 운영 칩은 운영자에게만 그 앞에 붙는다(다른 사람의 메뉴에는 자리도 없다). 캐릭터에는 운영자 표시를 하지 않는다.
 * 내 정보에는 안 읽은 공지나 새 답글이 있으면 느낌표가 붙는다(앱 정보 탭에서 본다).
 */
export function fixedMenuItems(user: UserDto | null = null, support: SupportOverviewDto | null = null): readonly MenuItem[] {
  return [
    ...(user?.operator ? [panelItem(OPERATOR_MENU_ID, '운영', 'shield')] : []),
    { ...panelItem('profile', '내 정보', 'person'), badge: alert(hasSupportNews(support), SUPPORT_ALERT_LABEL) },
    HIDE_ITEM,
  ];
}

function mainMenuItems(state: MenuState, user: UserDto): readonly MenuItem[] {
  const shown = arrangeMenu(customEntries(state, user), state.prefs ?? DEFAULT_MENU_PREFS);
  return [...shown, ...fixedMenuItems(user, state.support ?? null)];
}

/** 팀이 있어야 볼 수 있는 하위 메뉴 */
const TEAM_LEVELS: readonly MenuLevel[] = ['welfare', 'assets', 'parking', 'weeklyReport'];

/**
 * 하위 메뉴는 로그인한 사용자에게만 있고, 복리후생비와 자산, 주차, 주간보고서는 팀도 있어야 한다. (팀 하위 메뉴는 팀이 없어도 열린다.)
 * 그사이 로그아웃하거나 팀을 나갔으면 처음 메뉴로 돌아간다.
 */
export function effectiveLevel(level: MenuLevel, user: UserDto | null): MenuLevel {
  if (!user) return 'main';
  return TEAM_LEVELS.includes(level) && !user.team ? 'main' : level;
}

/** 펫을 눌렀을 때 뜨는 메뉴 칩 목록. 위에서 아래로 쌓이는 순서다. */
export function menuItems(state: MenuState): readonly MenuItem[] {
  const { user } = state;
  if (!user) return LOGGED_OUT_ITEMS;
  const level = effectiveLevel(state.level, user);
  if (level === 'welfare') return welfareMenuItems(user, state.overview);
  if (level === 'asana') return asanaMenuItems(state.asana ?? null, state.asanaNews ?? 0);
  if (level === 'mailplug') return mailplugMenuItems(state.mailplug ?? null);
  if (level === 'assets') return assetsMenuItems(user, state.assets ?? null);
  if (level === 'parking') return parkingMenuItems(user, state.parking ?? null);
  if (level === 'weeklyReport') return weeklyReportMenuItems(user, state.weeklyReport ?? null);
  if (level === 'team') return teamMenuItems(user, state.requestCount, state.teamSpace ?? null);
  return mainMenuItems(state, user);
}

/** 로그인 상태만으로 만드는 처음 메뉴 (배지와 잠금 정보가 아직 없을 때) */
export const menuItemsForUser = (user: UserDto | null): readonly MenuItem[] =>
  menuItems({ user, level: 'main', requestCount: 0, overview: null });

/**
 * 칩을 눌렀을 때 메뉴가 어떻게 되는지.
 * say: 잠긴 칩이라 메뉴는 그대로 두고 캐릭터가 이유를 말한다 / level: 칩 목록만 바뀐다 / close: 메뉴를 닫고 동작을 실행한다.
 */
export type MenuStep =
  | { kind: 'say'; itemId: string; reason: LockReason }
  | { kind: 'level'; level: MenuLevel }
  | { kind: 'close'; action: MenuAction };

export function menuStep(chosen: MenuItem): MenuStep {
  if (chosen.lockReason !== null) return { kind: 'say', itemId: chosen.id, reason: chosen.lockReason };
  if (chosen.action.kind === 'submenu') return { kind: 'level', level: chosen.action.level };
  if (chosen.action.kind === 'back') return { kind: 'level', level: 'main' };
  return { kind: 'close', action: chosen.action };
}

/** 팀 관리자에게는 주장 완장을 채운다. */
export const isTeamAdmin = (user: UserDto | null): boolean => user?.team?.role === 'admin';

/**
 * 메뉴를 접어 둔 동안 캐릭터 위에 느낌표를 띄울지. 처음 메뉴에 보이는 칩만 본다: 숨긴 칩의 느낌표는 세지 않는다.
 * 자물쇠(인증)는 세지 않는다: 메뉴 안에서만 보인다.
 */
export function hasMenuAlert(state: MenuState): boolean {
  return menuItems({ ...state, level: 'main' }).some((entry) => entry.badge?.kind === 'alert');
}
