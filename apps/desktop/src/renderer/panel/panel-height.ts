/** 화면 배율이 정수가 아니면 창 높이가 1px쯤 어긋나 스크롤이 생길 수 있어 조금 여유를 둔다. */
const FIT_SLACK_PX = 2;
/** 잰 값에 섞이는 소수점 아래 오차(0.00002px 등)를 지우는 자리수 */
const MEASURE_PRECISION = 100;

export interface PanelMeasure {
  /** 소수점까지 잰 값(getBoundingClientRect). offsetHeight 같은 정수 값을 넣으면 안 된다. */
  frameHeight: number;
  bodyHeight: number;
  paddingHeight: number;
  contentHeight: number;
  /** 열려 있는 확인 창이 요구하는 창 높이. 없으면 0 */
  dialogNeed: number;
}

/**
 * 화면 내용에 맞는 창 높이(CSS px). (순수 계산)
 * 제목 띠와 테두리의 높이는 창 높이가 달라져도 같아야 한다: 정수로 읽으면 창 높이에 따라 1px씩 달라져,
 * 맞추고 다시 재기를 끝없이 되풀이한다(배율 125%에서 창이 떨렸다).
 */
export function panelHeightFor({ frameHeight, bodyHeight, paddingHeight, contentHeight, dialogNeed }: PanelMeasure): number {
  const needed = frameHeight - bodyHeight + paddingHeight + contentHeight;
  return Math.max(Math.ceil(Math.round(needed * MEASURE_PRECISION) / MEASURE_PRECISION) + FIT_SLACK_PX, dialogNeed);
}
