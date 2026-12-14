import { describe, expect, it } from 'vitest';
import {
  bodyPositionOf,
  bodyRectOf,
  bubbleSide,
  keepRectOf,
  PET_ANCHOR,
  PET_BODY_SIZE,
  PET_BUBBLE_ROOM,
  PET_CHARACTER_SIZE,
  PET_MENU_ROOM,
  PET_WINDOW_SIZE,
  placeMenu,
  settlePet,
  windowPositionOf,
} from './pet-layout';

const AREA = { x: 0, y: 0, width: 1920, height: 1040 };
const SECOND = { x: 1920, y: 0, width: 1280, height: 984 };
/** 몸통 상자의 왼쪽 위가 bodyX인 창 */
const windowAt = (bodyX: number, y = 400) => ({ ...windowPositionOf({ x: bodyX, y }), ...PET_WINDOW_SIZE });

describe('pet window layout', () => {
  it('widens the window by the same bubble room on both sides', () => {
    expect(PET_WINDOW_SIZE.width).toBe(PET_BODY_SIZE.width + 2 * PET_BUBBLE_ROOM);
    expect(PET_BODY_SIZE).toEqual({ width: 208, height: 692 });
  });

  it('leaves the same room for the menu above and below the character', () => {
    expect(PET_WINDOW_SIZE.height).toBe(PET_MENU_ROOM + PET_CHARACTER_SIZE.height + PET_MENU_ROOM);
    expect(PET_ANCHOR).toEqual({ x: PET_WINDOW_SIZE.width / 2, y: PET_MENU_ROOM + PET_CHARACTER_SIZE.height });
  });

  it('keeps the feet where older versions drew them, so a saved position shows the character at the same spot', () => {
    // 예전 창(높이 692)은 캐릭터의 발이 몸통 상자의 바닥에서 16px 위였다.
    expect(PET_ANCHOR.y).toBe(PET_BODY_SIZE.height - 16);
    expect(PET_ANCHOR.x).toBe(PET_BUBBLE_ROOM + PET_BODY_SIZE.width / 2);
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

describe('keepRectOf', () => {
  it('is the character with a little room over the head and under the feet', () => {
    expect(keepRectOf({ x: 0, y: 0 }, 1)).toEqual({ x: 232, y: 532, width: 96, height: 160 });
    expect(keepRectOf({ x: 1000, y: -200 }, 1)).toEqual({ x: 1232, y: 332, width: 96, height: 160 });
  });

  it('shrinks toward the feet with the pet size', () => {
    expect(keepRectOf({ x: 0, y: 0 }, 0.5)).toEqual({ x: 256, y: 604, width: 48, height: 80 });
  });

  it('gives whole pixels at a size that does not divide evenly', () => {
    expect(keepRectOf({ x: 0, y: 0 }, 5 / 6)).toEqual({ x: 240, y: 556, width: 80, height: 134 });
  });
});

describe('settlePet', () => {
  it('leaves a pet that is inside the work area where it is', () => {
    expect(settlePet({ x: 800, y: 100 }, 1, AREA)).toEqual({ x: 800, y: 100 });
  });

  it('lets the character go all the way to the top: only the character has to stay inside', () => {
    expect(settlePet({ x: 800, y: -900 }, 1, AREA)).toEqual({ x: 800, y: -532 });
    expect(keepRectOf(settlePet({ x: 800, y: -900 }, 1, AREA), 1).y).toBe(AREA.y);
  });

  it('stops at the bottom where it always did', () => {
    expect(settlePet({ x: 800, y: 900 }, 1, AREA)).toEqual({ x: 800, y: AREA.height - PET_BODY_SIZE.height });
  });

  it('lets the character touch the left and right edges', () => {
    expect(settlePet({ x: -900, y: 100 }, 1, AREA)).toEqual({ x: -232, y: 100 });
    expect(settlePet({ x: 5000, y: 100 }, 1, AREA)).toEqual({ x: AREA.width - 328, y: 100 });
  });

  it('follows the pet size', () => {
    expect(settlePet({ x: -900, y: -900 }, 0.5, AREA)).toEqual({ x: -256, y: -604 });
  });

  it('stays on the display it is given', () => {
    expect(settlePet({ x: 0, y: -900 }, 1, SECOND)).toEqual({ x: SECOND.x - 232, y: -532 });
  });
});

describe('placeMenu', () => {
  const LAPTOP = { x: 0, y: 0, width: 1440, height: 800 };

  it('opens upward when there is room above', () => {
    expect(placeMenu({ x: 800, y: 348 }, 1, 9, AREA, 'up')).toEqual({ side: 'up', window: { x: 800, y: 348 } });
  });

  it('opens downward when the character is near the top', () => {
    expect(placeMenu({ x: 800, y: -532 }, 1, 9, AREA, 'up')).toEqual({ side: 'down', window: { x: 800, y: -532 } });
  });

  it('just fits upward with the largest menu where older versions kept the pet', () => {
    expect(placeMenu({ x: 800, y: 0 }, 1, 10, AREA, 'up')).toEqual({ side: 'up', window: { x: 800, y: 0 } });
  });

  it('keeps the side it already has while both fit', () => {
    expect(placeMenu({ x: 800, y: 0 }, 1, 3, AREA, 'down').side).toBe('down');
    expect(placeMenu({ x: 800, y: 0 }, 1, 3, AREA, 'up').side).toBe('up');
  });

  it('moves the pet just enough when neither side fits, toward the side that needs less', () => {
    // 위로는 34px, 아래로는 246px 모자란다.
    expect(placeMenu({ x: 600, y: -100 }, 1, 9, LAPTOP, 'up')).toEqual({ side: 'up', window: { x: 600, y: -66 } });
    // 위로는 234px, 아래로는 46px 모자란다.
    expect(placeMenu({ x: 600, y: -300 }, 1, 9, LAPTOP, 'up')).toEqual({ side: 'down', window: { x: 600, y: -346 } });
  });

  it('keeps the preferred side on a tie', () => {
    // 위로도 아래로도 140px 모자란다.
    expect(placeMenu({ x: 600, y: -206 }, 1, 9, LAPTOP, 'down').side).toBe('down');
    expect(placeMenu({ x: 600, y: -206 }, 1, 9, LAPTOP, 'up').side).toBe('up');
  });

  it('never pushes the character off a screen too short for the menu', () => {
    const short = { x: 0, y: 0, width: 1280, height: 600 };
    const rest = settlePet({ x: 400, y: 900 }, 1, short);

    expect(placeMenu(rest, 1, 10, short, 'up')).toEqual({ side: 'up', window: rest });
  });

  it('slides sideways when the menu is wider than the room beside the character', () => {
    expect(placeMenu({ x: -232, y: 348 }, 1, 9, AREA, 'up').window).toEqual({ x: -188, y: 348 });
    expect(placeMenu({ x: AREA.width - 328, y: 348 }, 1, 9, AREA, 'up').window).toEqual({ x: AREA.width - 376, y: 348 });
  });

  it('needs less room at a smaller pet size', () => {
    expect(placeMenu({ x: 600, y: -300 }, 0.5, 9, LAPTOP, 'up')).toEqual({ side: 'up', window: { x: 600, y: -300 } });
  });

  it('treats more chips than the menu can hold as the largest menu', () => {
    expect(placeMenu({ x: 800, y: 0 }, 1, 40, AREA, 'up')).toEqual(placeMenu({ x: 800, y: 0 }, 1, 10, AREA, 'up'));
  });

  it('does nothing for an empty menu', () => {
    expect(placeMenu({ x: -232, y: -532 }, 1, 0, AREA, 'down')).toEqual({ side: 'down', window: { x: -232, y: -532 } });
  });
});

describe('placement on any display, at any pet size', () => {
  const AREAS = [
    AREA,
    SECOND,
    // 주 화면의 왼쪽 아래에 붙은 모니터(좌표가 음수)
    { x: -1920, y: 282, width: 1920, height: 1080 },
    // 메뉴보다 낮은 화면
    { x: 0, y: 0, width: 1280, height: 600 },
  ];
  const FACTORS = [3 / 6, 4 / 6, 5 / 6, 1];
  const inside = (rect: { x: number; y: number; width: number; height: number }, area: typeof AREA): boolean =>
    rect.x >= area.x &&
    rect.y >= area.y &&
    rect.x + rect.width <= area.x + area.width &&
    rect.y + rect.height <= area.y + area.height;
  const cases = AREAS.flatMap((area) =>
    FACTORS.flatMap((factor) => {
      const points: { x: number; y: number }[] = [];
      for (let x = area.x - 700; x <= area.x + area.width + 200; x += 173) {
        for (let y = area.y - 900; y <= area.y + area.height + 200; y += 97) points.push({ x, y });
      }
      return points.map((point) => ({ area, factor, point }));
    }),
  );

  it('always brings the whole character inside, in whole pixels, and settling twice changes nothing', () => {
    for (const { area, factor, point } of cases) {
      const settled = settlePet(point, factor, area);

      expect(inside(keepRectOf(settled, factor), area)).toBe(true);
      expect(Number.isInteger(settled.x) && Number.isInteger(settled.y)).toBe(true);
      expect(settlePet(settled, factor, area)).toEqual(settled);
    }
  });

  it('never moves the character off the display to make room for the menu', () => {
    for (const { area, factor, point } of cases) {
      const rest = settlePet(point, factor, area);
      for (const chips of [1, 4, 9, 10]) {
        for (const prefer of ['up', 'down'] as const) {
          const placed = placeMenu(rest, factor, chips, area, prefer);

          expect(inside(keepRectOf(placed.window, factor), area)).toBe(true);
          expect(Number.isInteger(placed.window.x) && Number.isInteger(placed.window.y)).toBe(true);
          // 한 번 정한 쪽은 그 자리에서 다시 물어도 그대로다(열려 있는 메뉴가 뒤집히지 않는다).
          expect(placeMenu(rest, factor, chips, area, placed.side).side).toBe(placed.side);
        }
      }
    }
  });
});
