import type { SupportOverviewDto } from '@deeri/shared';

/** 공지와 의견: 메뉴와 화면이 함께 쓰는 작은 규칙. (순수 계산) */

/** 안 읽은 공지나 새 답글이 있다: 「내 정보」와 앱 정보 탭에 느낌표를 붙인다. */
export const hasSupportNews = (overview: SupportOverviewDto | null): boolean =>
  overview !== null && overview.unreadNotices + overview.unreadReplies > 0;

export const FEEDBACK_SENT_NOTICE = '의견을 전달했습니다.';
export const FEEDBACK_DELETED_NOTICE = '의견을 삭제했습니다.';
