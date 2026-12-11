/**
 * 팀 관리 화면의 높이 예산. (순수 계산)
 * 패널 창은 800px을 넘지 못하고 화면 전체가 스크롤되어서는 안 되므로, 한 쪽에 몇 줄을 둘지 여기서 정한다.
 * 아래 값들은 team.css / ui.css / panel.css의 실제 치수와 같아야 한다.
 */
export const PANEL_MAX_HEIGHT = 800;
/** 창 테두리(3×2) + 제목 띠(40) + 본문 여백(24×2) + 배율 오차 여유(2). 실제 창은 이보다 1px쯤 작게 나온다. */
export const PANEL_CHROME_HEIGHT = 96;

/**
 * 팀 이름·코드 상자: 테두리 6 + 여백 24 + 제목 줄 30(관리자의 연필 버튼은 이 줄 안에 걸친다) + 안내 한 줄 15
 * + 간격 8 + 코드 줄 35 + 그림자 자리 4
 */
export const TEAM_HEAD_HEIGHT = 122;
/** 구역 사이 간격 */
const SECTION_GAP = 8;
/** 목록 제목 줄(22)과 목록 사이 간격(4) */
const LIST_HEAD_HEIGHT = 26;
const ROW_HEIGHT = 52;
const BORDER = 3;
/** 팀 나가기 줄: 작은 버튼 32 + 그림자 3 */
const LEAVE_ROW_HEIGHT = 35;
/** 승인·거절이나 불러오기가 실패했을 때 뜨는 오류 상자 한 개(한 줄 문구)와 그 위 간격 */
export const ERROR_NOTICE_ALLOWANCE = 42;

export interface TeamPageSizes {
  requests: number;
  members: number;
}

/**
 * 한 쪽에 보여 줄 줄 수.
 * 가입 요청 구역이 있을 때는 두 목록과 오류 상자 하나가 한 화면에 들어가도록 팀원 수를 줄인다.
 */
export function teamPageSizes(hasRequests: boolean): TeamPageSizes {
  return hasRequests ? { requests: 3, members: 4 } : { requests: 3, members: 7 };
}

const listHeight = (rows: number): number => LIST_HEAD_HEIGHT + rows * ROW_HEIGHT + (rows + 1) * BORDER;

/** 팀원 화면의 창 전체 높이(px). requestRows가 0이면 가입 요청 구역이 없다. */
export function teamScreenHeight(rows: { requestRows: number; memberRows: number }): number {
  const sections = [
    TEAM_HEAD_HEIGHT,
    ...(rows.requestRows > 0 ? [listHeight(rows.requestRows)] : []),
    listHeight(rows.memberRows),
    LEAVE_ROW_HEIGHT,
  ];
  const content = sections.reduce((sum, height) => sum + height, 0) + (sections.length - 1) * SECTION_GAP;
  return PANEL_CHROME_HEIGHT + content;
}
