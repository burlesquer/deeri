import { z } from 'zod';

/** 아직 준비 중인 업무 기능. 실제 기능이 붙으면 레지스트리의 component만 바꾸면 된다. (지금은 없다) */
export const FEATURE_IDS: readonly string[] = [];
export type FeatureId = never;

/** 복리후생비(복후비) 화면들. 펫 메뉴의 복리후생비 하위 메뉴에서 열린다. */
export const WELFARE_ROUTES = [
  'welfare-usage',
  'welfare-alarms',
  'welfare-account',
  'welfare-download',
  'welfare-admin',
] as const;
export type WelfareRoute = (typeof WELFARE_ROUTES)[number];

/** 아사나 화면들. 펫 메뉴의 아사나 하위 메뉴에서 열린다. */
export const ASANA_ROUTES = ['asana-rooms', 'asana-account'] as const;
export type AsanaRoute = (typeof ASANA_ROUTES)[number];

/** 메일플러그 화면들. 펫 메뉴의 메일플러그 하위 메뉴에서 열린다. */
export const MAILPLUG_ROUTES = ['mailplug-leave', 'mailplug-account'] as const;
export type MailplugRoute = (typeof MAILPLUG_ROUTES)[number];

/** 자산 화면들. 펫 메뉴의 자산 하위 메뉴에서 열린다. 취합와 관리자 설정은 자산 관리자만 쓴다. */
export const ASSET_ROUTES = ['assets-status', 'assets-download', 'assets-admin'] as const;
export type AssetRoute = (typeof ASSET_ROUTES)[number];

/** 팀 게시판과 팀 일정. 펫 메뉴의 팀 하위 메뉴에서 열리고, 팀이 있어야 쓸 수 있다. (팀원 화면은 'team') */
export const TEAM_SPACE_ROUTES = ['team-board', 'team-schedule'] as const;
export type TeamSpaceRoute = (typeof TEAM_SPACE_ROUTES)[number];

/** 주차 화면들. 펫 메뉴의 주차 하위 메뉴에서 열린다. 계정은 주차 관리자만 쓴다. */
export const PARKING_ROUTES = ['parking-apply', 'parking-manage', 'parking-account'] as const;
export type ParkingRoute = (typeof PARKING_ROUTES)[number];

/** 주간보고서 화면들. 펫 메뉴의 주간보고서 하위 메뉴에서 열린다. 취합과 관리자 설정은 주간보고서 관리자만 쓴다(weekly-report-access.ts). */
export const WEEKLY_REPORT_ROUTES = [
  'weekly-report-write',
  'weekly-report-status',
  'weekly-report-collect',
  'weekly-report-admin',
] as const;
export type WeeklyReportRoute = (typeof WEEKLY_REPORT_ROUTES)[number];

export const PANEL_ROUTES = [
  'update',
  'login',
  'signup',
  'reset',
  'profile',
  'team',
  /** 운영 화면(공지, 의견함, 현황). 운영자에게만 열린다(operator-access.ts) */
  'operator',
  ...TEAM_SPACE_ROUTES,
  ...WELFARE_ROUTES,
  ...ASANA_ROUTES,
  ...MAILPLUG_ROUTES,
  ...ASSET_ROUTES,
  ...PARKING_ROUTES,
  ...WEEKLY_REPORT_ROUTES,
] as const;
export type PanelRoute = (typeof PANEL_ROUTES)[number];

export const panelRouteSchema = z.enum(PANEL_ROUTES);

/** 패널이 보여 줄 화면과, 그 화면 위에 띄울 한 줄 안내(다른 화면에서 돌려보낸 이유 등) */
export interface PanelLocation {
  route: PanelRoute;
  notice: string | null;
}

/** 로그인 없이 볼 수 있는 화면. 앱 업데이트는 로그인하지 않아도 할 수 있어야 한다. */
export const PUBLIC_ROUTES: readonly PanelRoute[] = ['login', 'signup', 'reset', 'update'];

export const isPublicRoute = (route: PanelRoute): boolean => PUBLIC_ROUTES.includes(route);

export const isFeatureRoute = (route: PanelRoute): route is FeatureId => FEATURE_IDS.includes(route);

export const isWelfareRoute = (route: PanelRoute): route is WelfareRoute =>
  (WELFARE_ROUTES as readonly string[]).includes(route);

export const isAssetRoute = (route: PanelRoute): route is AssetRoute =>
  (ASSET_ROUTES as readonly string[]).includes(route);

export const isTeamSpaceRoute = (route: PanelRoute): route is TeamSpaceRoute =>
  (TEAM_SPACE_ROUTES as readonly string[]).includes(route);
