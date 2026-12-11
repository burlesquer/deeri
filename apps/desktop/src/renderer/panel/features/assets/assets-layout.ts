import type { StatusCard } from './status-card';

/**
 * 팀 자산 화면의 한 쪽 크기. (순수 값)
 * 패널 창은 800px을 넘지 못하고 화면 전체가 스크롤되어서는 안 되므로(team-layout.ts와 같은 예산: 본문 704px),
 * 목록마다 한 쪽에 몇 줄을 둘지 여기서 정한다. 줄 높이는 팀원 줄과 같은 52px(+테두리 3), 작은 줄은 32px(+선 1)이다.
 */

/**
 * 현황: 목록(제목 26 + 줄) + 추가 버튼 줄(35) + 오류 상자 여유(42).
 * 취합 카드가 있으면 그만큼 줄인다: 서명 카드(작은 글 세 줄과 버튼)는 약 170px,
 * 서명 완료 카드(작은 글 두 줄과 버튼)는 약 150px, 서명 기한 지남 카드(버튼 없음)는 약 80px이다.
 */
export function assetPageRows(card: StatusCard['status'] | null): number {
  if (card === 'pending') return 5;
  if (card === 'confirmed') return 6;
  return card === 'deemed' ? 7 : 9;
}

/** 취합: 취합 카드(글 두 줄과 버튼 줄, 약 150px) + 결과 안내 한 줄 + 팀원 줄(52px) */
export const TEAM_MEMBER_ROWS = 6;

/** 관리자 설정 > 항목 관리: 탭 줄 아래에 구분과 용도 두 목록, 안내 한 줄이 한 화면에 들어간다. (슬랙 봇 카드는 토큰 관리 탭) */
export const OPTION_ROWS = 6;
