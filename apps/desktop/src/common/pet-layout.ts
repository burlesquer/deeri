/**
 * 펫 창의 자리 계산. (순수 계산)
 * 창은 캐릭터와 메뉴가 들어가는 "몸통 상자"의 양옆에 말풍선 자리를 붙인 고정 크기다.
 * 몸통 상자는 창의 한가운데에 있고, 저장하는 위치와 화면 밖으로 나가지 않게 막는 기준은 몸통 상자다.
 * 그래서 말풍선 자리(투명하고 마우스가 통과한다)는 화면 가장자리 밖으로 나갈 수 있다.
 */
interface Point {
  x: number;
  y: number;
}

interface Size {
  width: number;
  height: number;
}

interface Rect extends Point, Size {}

/** 캐릭터(96×132) + 둥실·가라앉기 여백 + 메뉴 칩 최대 10개(칩 44 + 간격 6)가 들어가는 상자. 10개는 운영자의 메뉴다(나머지는 9개) */
export const PET_BODY_SIZE: Size = { width: 208, height: 692 };

/**
 * 몸통 상자 한쪽 옆에 두는 말풍선 자리.
 * 캐릭터와의 간격 16 + 말풍선(한 줄 12자 180 + 여백 24 + 테두리 6) + 그림자 4 = 230에서,
 * 몸통 상자 안의 캐릭터 옆 여백 56을 뺀 값을 넉넉히 올림했다. pet.css의 말풍선 치수와 맞아야 한다.
 */
export const PET_BUBBLE_ROOM = 176;

export const PET_WINDOW_SIZE: Size = {
  width: PET_BODY_SIZE.width + 2 * PET_BUBBLE_ROOM,
  height: PET_BODY_SIZE.height,
};

/** 몸통 상자의 위치(저장되는 값) → 창의 위치 */
export const windowPositionOf = (body: Point): Point => ({ x: body.x - PET_BUBBLE_ROOM, y: body.y });

/** 창의 위치 → 몸통 상자의 위치 */
export const bodyPositionOf = (window: Point): Point => ({ x: window.x + PET_BUBBLE_ROOM, y: window.y });

export const bodyRectOf = (window: Point): Rect => ({ ...bodyPositionOf(window), ...PET_BODY_SIZE });

/** 말풍선이 캐릭터의 어느 쪽에 뜨는지 */
export const BUBBLE_SIDES = ['right', 'left'] as const;
export type BubbleSide = (typeof BUBBLE_SIDES)[number];

/**
 * 창과 그 창이 있는 디스플레이의 작업 영역으로 말풍선 쪽을 정한다.
 * 기본은 오른쪽. 오른쪽 말풍선 자리가 작업 영역 밖으로 나가면 왼쪽으로 뒤집는다.
 * 양쪽 다 모자라면(아주 좁은 화면) 더 넓은 쪽, 같으면 오른쪽.
 */
export function bubbleSide(window: Rect, area: Rect): BubbleSide {
  const body = bodyRectOf(window);
  const rightRoom = area.x + area.width - (body.x + body.width);
  const leftRoom = body.x - area.x;
  if (rightRoom >= PET_BUBBLE_ROOM) return 'right';
  if (leftRoom >= PET_BUBBLE_ROOM) return 'left';
  return leftRoom > rightRoom ? 'left' : 'right';
}
