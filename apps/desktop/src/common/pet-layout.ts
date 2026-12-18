/**
 * 펫 창의 자리 계산. (순수 계산)
 * 창은 고정 크기다: 캐릭터를 가운데 두고 위아래로 메뉴가 펼쳐질 자리를, 양옆으로 말풍선 자리를 붙였다.
 * 화면 밖으로 나가지 않게 막는 것은 캐릭터와, 좌우로는 메뉴의 폭뿐이다. 나머지 자리는 투명하고 마우스가 통과하므로 화면 가장자리 밖으로 나가도 된다.
 * 그래서 캐릭터를 화면 맨 위와 맨 아래까지 둘 수 있고, 메뉴는 자리가 있는 쪽(위 또는 아래)으로 펼친다.
 * 좌우 가장자리에서는 메뉴가 들어갈 만큼 안쪽에서 멈춘다: 메뉴를 열고 닫을 때 캐릭터가 옆으로 움직이지 않는다.
 * 저장하는 위치는 예전부터 쓰던 "몸통 상자"(창의 위쪽 가운데 208×692)의 왼쪽 위다: 예전 버전이 저장한 위치에서도 캐릭터가 같은 자리에 나타난다.
 * 캐릭터와 메뉴(말풍선 포함)는 크기를 따로 고른다(common/pet-zoom.ts의 PetScale): 캐릭터의 치수에는 character를, 메뉴의 치수에는 menu를 곱한다.
 */
import type { PetScale } from './pet-zoom';

interface Point {
  x: number;
  y: number;
}

interface Size {
  width: number;
  height: number;
}

interface Rect extends Point, Size {}

/** 가장 큰 크기(common/pet-zoom.ts)의 캐릭터 */
export const PET_CHARACTER_SIZE: Size = { width: 96, height: 132 };

/**
 * 캐릭터 + 메뉴 칩 최대 10개가 위로 펼쳐지는 상자. 예전 창의 가운데 부분이고, 저장하는 위치의 기준이다.
 * 캐릭터의 발은 이 상자의 바닥에서 16px 위에 있다.
 */
export const PET_BODY_SIZE: Size = { width: 208, height: 692 };

/** 메뉴에 그리는 칩의 최대 개수. 지금 가장 긴 메뉴인 운영자의 처음 메뉴가 꼭 10개다(나머지는 9개): 칩을 더 늘리려면 PET_MENU_ROOM도 함께 늘려야 한다. */
export const PET_MENU_MAX_CHIPS = 10;

/** 캐릭터의 위와 아래에 각각 두는 메뉴 자리: 칩 10개(칩 44 + 간격 6 = 494)와 캐릭터와의 간격(26), 가장자리 여백이 들어간다. */
export const PET_MENU_ROOM = 544;

/** 캐릭터와 메뉴 사이. 메뉴의 여백이라 메뉴 크기를 따른다. 위로 펼칠 때는 둥실 떠오르는 캐릭터(HEAD_ROOM)만큼 더 띄운다. */
const MENU_GAP = 14;

// pet.css의 칩 치수와 맞아야 한다.
const CHIP_HEIGHT = 44;
const CHIP_GAP = 6;
const MENU_WIDTH = 168;
const CHIP_SHADOW = 4;
/** 펼친 메뉴와 화면 가장자리 사이에 남기는 여백 */
const MENU_MARGIN = 8;
/** 둥실 떠오를 때 머리 위로 올라가는 만큼(2칸). 캐릭터 크기를 따른다. */
const HEAD_ROOM = 12;
/** 발 아래 여백: 잠들 때 2칸(12px) 가라앉아도 화면 밖으로 잘리지 않는다. */
const FOOT_ROOM = 16;

/**
 * 몸통 상자 한쪽 옆에 두는 말풍선 자리.
 * 캐릭터와의 간격 16 + 말풍선(한 줄 12자 180 + 여백 24 + 테두리 6) + 그림자 4 = 230에서,
 * 몸통 상자 안의 캐릭터 옆 여백 56을 뺀 값을 넉넉히 올림했다. pet.css의 말풍선 치수와 맞아야 한다.
 */
export const PET_BUBBLE_ROOM = 176;

export const PET_WINDOW_SIZE: Size = {
  width: PET_BODY_SIZE.width + 2 * PET_BUBBLE_ROOM,
  height: PET_MENU_ROOM + PET_CHARACTER_SIZE.height + PET_MENU_ROOM,
};

/** 창 안에서 캐릭터의 발(아래 가운데)이 놓이는 점. 크기를 줄여도 이 점은 그대로다. */
export const PET_ANCHOR: Point = {
  x: PET_WINDOW_SIZE.width / 2,
  y: PET_MENU_ROOM + PET_CHARACTER_SIZE.height,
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

const clamp = (value: number, min: number, max: number): number => Math.min(Math.max(value, min), Math.max(min, max));

/**
 * 화면 안에 있어야 하는 부분. (화면 좌표, 정수)
 * 위아래로는 캐릭터와 머리 위·발 아래의 작은 여백, 좌우로는 펼친 메뉴의 폭이다.
 * 메뉴는 보통 캐릭터보다 넓지만, 메뉴만 줄이면 캐릭터가 더 넓을 수 있다: 둘 가운데 넓은 쪽을 따른다.
 * 캐릭터와 메뉴는 발을 기준으로 줄어든다.
 */
export function keepRectOf(window: Point, scale: PetScale): Rect {
  const halfCharacter = (PET_CHARACTER_SIZE.width / 2) * scale.character;
  const reachLeft = Math.max((MENU_WIDTH / 2 + MENU_MARGIN) * scale.menu, halfCharacter);
  const reachRight = Math.max((MENU_WIDTH / 2 + CHIP_SHADOW + MENU_MARGIN) * scale.menu, halfCharacter);
  const left = Math.floor(window.x + PET_ANCHOR.x - reachLeft);
  const top = Math.floor(window.y + PET_ANCHOR.y - (PET_CHARACTER_SIZE.height + HEAD_ROOM) * scale.character);
  const right = Math.ceil(window.x + PET_ANCHOR.x + reachRight);
  const bottom = Math.ceil(window.y + PET_ANCHOR.y + FOOT_ROOM * scale.character);
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/** 캐릭터(와 메뉴의 폭)가 작업 영역 안에 들어오도록 창의 위치를 조정한다. 끌어다 놓은 자리가 곧 캐릭터가 쉬는 자리다. */
export function settlePet(window: Point, scale: PetScale, area: Rect): Point {
  const keep = keepRectOf(window, scale);
  const x = clamp(keep.x, area.x, area.x + area.width - keep.width);
  const y = clamp(keep.y, area.y, area.y + area.height - keep.height);
  return { x: Math.round(window.x + x - keep.x), y: Math.round(window.y + y - keep.y) };
}

/** 실제로 띄우는 창: 화면 좌표의 상자와, 온전한 창에서 왼쪽·위가 잘려 나간 만큼 */
export interface PetFrame {
  bounds: Rect;
  cut: Point;
}

const NO_CUT: Point = { x: 0, y: 0 };

/**
 * 창을 캐릭터가 있는 디스플레이 안으로 잘라 낸다. display는 그 디스플레이의 전체 영역이고, 자를 필요가 없으면 null이다.
 * macOS는 여러 디스플레이에 걸친 창을 한 디스플레이에만 그린다. 창은 캐릭터보다 훨씬 커서(메뉴·말풍선 자리),
 * 디스플레이가 만나는 곳에서는 옆 디스플레이에 더 많이 걸칠 수 있고, 그러면 캐릭터가 있는 쪽이 그려지지 않는다.
 * 잘라 낸 창은 캐릭터가 있는 디스플레이에만 걸친다. 왼쪽·위가 잘리면 창 안의 내용이 그만큼 밀리므로,
 * 펫 창은 cut만큼 캐릭터를 당겨 그린다(petAnchorAt).
 * 창이 그 디스플레이와 겹치지 않으면(끄는 중에 화면 사이의 빈 곳) 자르지 않는다.
 */
export function clipPetWindow(window: Point, display: Rect | null): PetFrame {
  const full: Rect = { x: Math.round(window.x), y: Math.round(window.y), ...PET_WINDOW_SIZE };
  if (!display) return { bounds: full, cut: NO_CUT };
  const left = Math.max(full.x, Math.ceil(display.x));
  const top = Math.max(full.y, Math.ceil(display.y));
  const right = Math.min(full.x + full.width, Math.floor(display.x + display.width));
  const bottom = Math.min(full.y + full.height, Math.floor(display.y + display.height));
  if (right <= left || bottom <= top) return { bounds: full, cut: NO_CUT };
  return {
    bounds: { x: left, y: top, width: right - left, height: bottom - top },
    cut: { x: left - full.x, y: top - full.y },
  };
}

const isCutAxis = (value: unknown, limit: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= limit;

/** 메인 프로세스에서 받은 cut을 읽는다. 읽을 수 없으면 잘리지 않은 것으로 본다. */
export function normalizePetCut(value: unknown): Point {
  if (typeof value !== 'object' || value === null) return NO_CUT;
  const { x, y } = value as { x?: unknown; y?: unknown };
  return isCutAxis(x, PET_WINDOW_SIZE.width) && isCutAxis(y, PET_WINDOW_SIZE.height) ? { x, y } : NO_CUT;
}

/** 왼쪽·위가 cut만큼 잘린 창 안에서 캐릭터의 발이 놓이는 점 */
export const petAnchorAt = (cut: Point): Point => ({ x: PET_ANCHOR.x - cut.x, y: PET_ANCHOR.y - cut.y });

/** 메뉴가 캐릭터의 어느 쪽으로 펼쳐지는지 */
export const MENU_SIDES = ['up', 'down'] as const;
export type MenuSide = (typeof MENU_SIDES)[number];

/**
 * 캐릭터의 발에서 펼친 메뉴의 가까운 쪽 끝까지의 거리. 펫 창이 이 값으로 메뉴를 놓고, placeMenu가 같은 값으로 자리를 잰다.
 * 위로는 캐릭터의 키와 떠오르는 만큼(캐릭터 크기)에 간격(메뉴 크기)을 더한다.
 */
export function menuOffsetOf(scale: PetScale): Record<MenuSide, number> {
  const gap = MENU_GAP * scale.menu;
  return { up: (PET_CHARACTER_SIZE.height + HEAD_ROOM) * scale.character + gap, down: gap };
}

export interface MenuPlacement {
  side: MenuSide;
  /** 메뉴가 열려 있는 동안의 창 위치. 쉬는 자리와 다르면 메뉴를 닫을 때 쉬는 자리로 돌아간다. */
  window: Point;
}

/**
 * 메뉴를 어느 쪽으로 펼칠지, 그동안 창을 어디에 둘지 정한다.
 * - prefer 쪽에 자리가 있으면 그쪽, 없고 반대쪽에 있으면 반대쪽. (열려 있는 메뉴는 지금 쪽을 prefer로 주어 뒤집히지 않게 한다)
 * - 위아래 모두 모자라면(낮은 화면의 가운데) 덜 모자란 쪽으로 펼치고, 모자란 만큼만 캐릭터를 비켜 준다.
 *   캐릭터가 화면 밖으로 나갈 만큼은 비키지 않는다: 메뉴보다 낮은 화면에서는 메뉴의 끝이 잘린다.
 * - 쉬는 자리(settlePet)는 이미 메뉴의 폭만큼 좌우 여유가 있어 옆으로는 움직이지 않는다.
 *   그보다 가장자리에 가깝게 남아 있던 자리(예전 버전이 저장한 자리)만 메뉴가 들어올 만큼 옆으로 비킨다.
 */
export function placeMenu(rest: Point, scale: PetScale, chips: number, area: Rect, prefer: MenuSide): MenuPlacement {
  const count = Math.min(Math.max(Math.trunc(chips), 0), PET_MENU_MAX_CHIPS);
  if (count === 0) return { side: prefer, window: rest };
  const menuHeight = count * CHIP_HEIGHT + (count - 1) * CHIP_GAP;
  const feet = rest.y + PET_ANCHOR.y;
  const offset = menuOffsetOf(scale);
  const top = feet - offset.up - (menuHeight + MENU_MARGIN) * scale.menu;
  const bottom = feet + offset.down + (menuHeight + CHIP_SHADOW + MENU_MARGIN) * scale.menu;
  /** 그쪽으로 펼쳤을 때 작업 영역 밖으로 나가는 만큼(0 이하면 들어간다) */
  const over: Record<MenuSide, number> = { up: area.y - top, down: bottom - (area.y + area.height) };
  const other: MenuSide = prefer === 'up' ? 'down' : 'up';
  const side = over[prefer] <= 0 ? prefer : over[other] <= 0 || over[other] < over[prefer] ? other : prefer;

  const keep = keepRectOf(rest, scale);
  const room = side === 'up' ? area.y + area.height - (keep.y + keep.height) : keep.y - area.y;
  const shift = Math.min(Math.max(over[side], 0), Math.max(room, 0));

  const slide = clamp(keep.x, area.x, area.x + area.width - keep.width) - keep.x;

  return {
    side,
    window: { x: Math.round(rest.x + slide), y: Math.round(rest.y + (side === 'up' ? shift : -shift)) },
  };
}
