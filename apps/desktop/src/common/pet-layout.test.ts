import { describe, expect, it } from 'vitest';
import {
  bodyPositionOf,
  bodyRectOf,
  bubbleSide,
  PET_BODY_SIZE,
  PET_BUBBLE_ROOM,
  PET_WINDOW_SIZE,
  windowPositionOf,
} from './pet-layout';

const AREA = { x: 0, y: 0, width: 1920, height: 1040 };
const SECOND = { x: 1920, y: 0, width: 1280, height: 984 };
/** 몸통 상자의 왼쪽 위가 bodyX인 창 */
const windowAt = (bodyX: number, y = 400) => ({ ...windowPositionOf({ x: bodyX, y }), ...PET_WINDOW_SIZE });

describe('pet window layout', () => {
  it('widens the window by the same bubble room on both sides, keeping the height', () => {
    expect(PET_WINDOW_SIZE).toEqual({
      width: PET_BODY_SIZE.width + 2 * PET_BUBBLE_ROOM,
      height: PET_BODY_SIZE.height,
    });
    expect(PET_BODY_SIZE).toEqual({ width: 208, height: 642 });
  });

  it('keeps the character at the same screen point: the body box sits in the middle of the window', () => {
    expect(windowPositionOf({ x: 1000, y: 300 })).toEqual({ x: 1000 - PET_BUBBLE_ROOM, y: 300 });
    expect(bodyPositionOf({ x: 1000 - PET_BUBBLE_ROOM, y: 300 })).toEqual({ x: 1000, y: 300 });
  });

  it('round-trips between the saved body position and the window position', () => {
    for (const point of [{ x: 0, y: 0 }, { x: -40, y: 12 }, { x: 2500, y: 448 }]) {
      expect(bodyPositionOf(windowPositionOf(point))).toEqual(point);
    }
  });

  it('gives the body box of a window', () => {
    expect(bodyRectOf({ x: 100, y: 50, ...PET_WINDOW_SIZE })).toEqual({ x: 100 + PET_BUBBLE_ROOM, y: 50, ...PET_BODY_SIZE });
  });
});

describe('bubbleSide', () => {
  it('speaks to the right when there is room', () => {
    expect(bubbleSide(windowAt(800), AREA)).toBe('right');
    expect(bubbleSide(windowAt(0), AREA)).toBe('right');
  });

  it('still fits on the right when the window just touches the right edge', () => {
    const bodyX = AREA.width - PET_BODY_SIZE.width - PET_BUBBLE_ROOM;

    expect(bubbleSide(windowAt(bodyX), AREA)).toBe('right');
    expect(bubbleSide(windowAt(bodyX + 1), AREA)).toBe('left');
  });

  it('flips to the left when the pet sits at the right edge of its display', () => {
    expect(bubbleSide(windowAt(AREA.width - PET_BODY_SIZE.width), AREA)).toBe('left');
    // 처음 실행했을 때의 자리(오른쪽 아래, 가장자리에서 24px)
    expect(bubbleSide(windowAt(AREA.width - PET_BODY_SIZE.width - 24), AREA)).toBe('left');
  });

  it('judges against the work area of the display the pet is on', () => {
    expect(bubbleSide(windowAt(SECOND.x + 20), SECOND)).toBe('right');
    expect(bubbleSide(windowAt(SECOND.x + SECOND.width - PET_BODY_SIZE.width), SECOND)).toBe('left');
  });

  it('picks the roomier side when neither fits, preferring the right on a tie', () => {
    const narrow = { x: 0, y: 0, width: 400, height: 800 };

    expect(bubbleSide(windowAt(150), narrow)).toBe('left');
    expect(bubbleSide(windowAt(40), narrow)).toBe('right');
    expect(bubbleSide(windowAt(96), narrow)).toBe('right');
  });
});
