import type { UserDto } from '@deeri/shared';
import type { PanelRoute } from '../../common/routes';
import { FEATURES } from './features/registry';

export type Navigate = (route: PanelRoute, notice?: string) => void;

/** 모든 화면 컴포넌트가 받는 공통 props */
export interface ScreenProps {
  navigate: Navigate;
  /** 로그인한 사용자. 공개 화면에서는 null일 수 있다. */
  user: UserDto | null;
  /** 이전 화면이 남긴 한 줄 안내 (예: 비밀번호 변경 완료) */
  notice: string | null;
}

const STATIC_TITLES = {
  update: '업데이트',
  login: '로그인',
  signup: '회원가입',
  reset: '비밀번호 찾기',
  profile: '내 정보',
  team: '팀원',
  operator: '운영',
  'team-board': '팀 게시판',
  'team-schedule': '팀 일정',
  'welfare-usage': '복리후생비 · 사용내역',
  'welfare-alarms': '복리후생비 · 알림',
  'welfare-account': '복리후생비 · 계정',
  'welfare-download': '복리후생비 · 취합',
  'welfare-admin': '복리후생비 · 관리자 설정',
  'asana-rooms': '아사나 · 회의실 예약',
  'asana-account': '아사나 · 계정',
  'mailplug-leave': '메일플러그 · 연차',
  'mailplug-account': '메일플러그 · 계정',
  'assets-status': '자산 · 현황',
  'assets-download': '자산 · 취합',
  'assets-admin': '자산 · 관리자 설정',
  'parking-apply': '주차 · 신청',
  'parking-manage': '주차 · 관리',
  'parking-account': '주차 · 계정',
  'weekly-report-write': '주간보고서 · 작성',
  'weekly-report-status': '주간보고서 · 현황',
  'weekly-report-collect': '주간보고서 · 취합',
  'weekly-report-admin': '주간보고서 · 관리자 설정',
} as const;

/** 제목 띠에 보여 줄 화면 이름 */
export const ROUTE_TITLES: Readonly<Record<PanelRoute, string>> = {
  ...STATIC_TITLES,
  ...Object.fromEntries(FEATURES.map((feature) => [feature.id, feature.label])),
};
