import { describe, expect, it } from 'vitest';
import {
  bodyPositionOf,
  bodyRectOf,
  bubbleSide,
  clipPetWindow,
  keepRectOf,
  menuOffsetOf,
  normalizePetCut,
  PET_ANCHOR,
  PET_BODY_SIZE,
  PET_BUBBLE_ROOM,
  PET_CHARACTER_SIZE,
  PET_MENU_ROOM,
  PET_WINDOW_SIZE,
  petAnchorAt,
  placeMenu,
  settlePet,
  windowPositionOf,
} from './pet-layout';
import type { PetScale } from './pet-zoom';

const AREA = { x: 0, y: 0, width: 1920, height: 1040 };
const SECOND = { x: 1920, y: 0, width: 1280, height: 984 };
/** 배율을 바로 적는다. 앱에서는 크기 단계에서만 나온다(petScaleOf). */
const scaleOf = (character: number, menu: number): PetScale => ({ character, menu }) as PetScale;
/** 캐릭터와 메뉴가 같은 배율 */
const even = (factor: number): PetScale => scaleOf(factor, factor);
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
  it('is as tall as the character with a little room over the head and under the feet', () => {
    expect(keepRectOf({ x: 0, y: 0 }, even(1))).toMatchObject({ y: 532, height: 160 });
    expect(keepRectOf({ x: 1000, y: -200 }, even(1))).toMatchObject({ y: 332, height: 160 });
  });

  it('is as wide as the menu, so the menu never has to push the character sideways', () => {
    // 메뉴 168 + 그림자 4 + 양쪽 여백 8씩 = 188, 캐릭터(96)는 그 안에서 왼쪽으로 44 들어가 있다.
    expect(keepRectOf({ x: 0, y: 0 }, even(1))).toEqual({ x: 188, y: 532, width: 188, height: 160 });
    expect(keepRectOf({ x: 1000, y: -200 }, even(1))).toEqual({ x: 1188, y: 332, width: 188, height: 160 });
  });

  it('shrinks toward the feet with the pet size', () => {
    expect(keepRectOf({ x: 0, y: 0 }, even(0.5))).toEqual({ x: 234, y: 604, width: 94, height: 80 });
  });

  it('gives whole pixels at a size that does not divide evenly', () => {
    const keep = keepRectOf({ x: 0, y: 0 }, even(5 / 6));

    expect(keep).toEqual({ x: 203, y: 556, width: 157, height: 134 });
  });

  it('stays as wide as the menu when only the character is smaller', () => {
    expect(keepRectOf({ x: 0, y: 0 }, scaleOf(0.5, 1))).toEqual({ x: 188, y: 604, width: 188, height: 80 });
  });

  it('is as wide as the character when the menu is narrower than it', () => {
    // 절반 크기의 메뉴(84 + 그림자 2 + 여백 4씩 = 94)보다 캐릭터(96)가 넓다.
    expect(keepRectOf({ x: 0, y: 0 }, scaleOf(1, 0.5))).toEqual({ x: 232, y: 532, width: 96, height: 160 });
  });
});

describe('menuOffsetOf', () => {
  it('puts the menu where it always was while both sizes are the same', () => {
    // 위: 캐릭터 132 + 떠오르는 12 + 간격 14, 아래: 간격 14
    expect(menuOffsetOf(even(1))).toEqual({ up: 158, down: 14 });
    expect(menuOffsetOf(even(0.5))).toEqual({ up: 79, down: 7 });
  });

  it('follows the character for its height and the menu for the gap', () => {
    expect(menuOffsetOf(scaleOf(0.5, 1))).toEqual({ up: 86, down: 14 });
    expect(menuOffsetOf(scaleOf(1, 0.5))).toEqual({ up: 151, down: 7 });
  });
});

describe('settlePet', () => {
  it('leaves a pet that is inside the work area where it is', () => {
    expect(settlePet({ x: 800, y: 100 }, even(1), AREA)).toEqual({ x: 800, y: 100 });
  });

  it('lets the character go all the way to the top: only the character has to stay inside', () => {
    expect(settlePet({ x: 800, y: -900 }, even(1), AREA)).toEqual({ x: 800, y: -532 });
    expect(keepRectOf(settlePet({ x: 800, y: -900 }, even(1), AREA), even(1)).y).toBe(AREA.y);
  });

  it('stops at the bottom where it always did', () => {
    expect(settlePet({ x: 800, y: 900 }, even(1), AREA)).toEqual({ x: 800, y: AREA.height - PET_BODY_SIZE.height });
  });

  it('stops short of the left and right edges, where the menu still fits beside the character', () => {
    expect(settlePet({ x: -900, y: 100 }, even(1), AREA)).toEqual({ x: -188, y: 100 });
    expect(settlePet({ x: 5000, y: 100 }, even(1), AREA)).toEqual({ x: AREA.width - 376, y: 100 });
  });

  it('follows the pet size', () => {
    expect(settlePet({ x: -900, y: -900 }, even(0.5), AREA)).toEqual({ x: -234, y: -604 });
  });

  it('settles a position between pixels to a whole pixel that stays settled', () => {
    for (const factor of [3 / 6, 4 / 6, 5 / 6, 1]) {
      for (const x of [-218.8, -218.5, -218.2, 1700.4, 1700.6]) {
        const settled = settlePet({ x, y: -600.5 }, even(factor), AREA);
        const keep = keepRectOf(settled, even(factor));

        expect(Number.isInteger(settled.x) && Number.isInteger(settled.y)).toBe(true);
        expect(keep.x).toBeGreaterThanOrEqual(AREA.x);
        expect(keep.x + keep.width).toBeLessThanOrEqual(AREA.x + AREA.width);
        expect(settlePet(settled, even(factor), AREA)).toEqual(settled);
      }
    }
  });

  it('stays on the display it is given', () => {
    expect(settlePet({ x: 0, y: -900 }, even(1), SECOND)).toEqual({ x: SECOND.x - 188, y: -532 });
  });
});

describe('placeMenu', () => {
  const LAPTOP = { x: 0, y: 0, width: 1440, height: 800 };

  it('opens upward when there is room above', () => {
    expect(placeMenu({ x: 800, y: 348 }, even(1), 9, AREA, 'up')).toEqual({ side: 'up', window: { x: 800, y: 348 } });
  });

  it('opens downward when the character is near the top', () => {
    expect(placeMenu({ x: 800, y: -532 }, even(1), 9, AREA, 'up')).toEqual({ side: 'down', window: { x: 800, y: -532 } });
  });

  it('just fits upward with the largest menu where older versions kept the pet', () => {
    expect(placeMenu({ x: 800, y: 0 }, even(1), 10, AREA, 'up')).toEqual({ side: 'up', window: { x: 800, y: 0 } });
  });

  it('keeps the side it already has while both fit', () => {
    expect(placeMenu({ x: 800, y: 0 }, even(1), 3, AREA, 'down').side).toBe('down');
    expect(placeMenu({ x: 800, y: 0 }, even(1), 3, AREA, 'up').side).toBe('up');
  });

  it('moves the pet just enough when neither side fits, toward the side that needs less', () => {
    // 위로는 34px, 아래로는 246px 모자란다.
    expect(placeMenu({ x: 600, y: -100 }, even(1), 9, LAPTOP, 'up')).toEqual({ side: 'up', window: { x: 600, y: -66 } });
    // 위로는 234px, 아래로는 46px 모자란다.
    expect(placeMenu({ x: 600, y: -300 }, even(1), 9, LAPTOP, 'up')).toEqual({ side: 'down', window: { x: 600, y: -346 } });
  });

  it('keeps the preferred side on a tie', () => {
    // 위로도 아래로도 140px 모자란다.
    expect(placeMenu({ x: 600, y: -206 }, even(1), 9, LAPTOP, 'down').side).toBe('down');
    expect(placeMenu({ x: 600, y: -206 }, even(1), 9, LAPTOP, 'up').side).toBe('up');
  });

  it('never pushes the character off a screen too short for the menu', () => {
    const short = { x: 0, y: 0, width: 1280, height: 600 };
    const rest = settlePet({ x: 400, y: 900 }, even(1), short);

    expect(placeMenu(rest, even(1), 10, short, 'up')).toEqual({ side: 'up', window: rest });
  });

  it('does not move sideways at the edges: the resting spot already leaves room for the menu', () => {
    const left = settlePet({ x: -900, y: 348 }, even(1), AREA);
    const right = settlePet({ x: 5000, y: 348 }, even(1), AREA);

    expect(placeMenu(left, even(1), 9, AREA, 'up').window).toEqual(left);
    expect(placeMenu(right, even(1), 9, AREA, 'up').window).toEqual(right);
  });

  it('still slides a pet that was left closer to the edge than it may rest (a spot saved by an older version)', () => {
    expect(placeMenu({ x: -232, y: 348 }, even(1), 9, AREA, 'up').window).toEqual({ x: -188, y: 348 });
    expect(placeMenu({ x: AREA.width - 328, y: 348 }, even(1), 9, AREA, 'up').window).toEqual({ x: AREA.width - 376, y: 348 });
  });

  it('needs less room at a smaller pet size', () => {
    expect(placeMenu({ x: 600, y: -300 }, even(0.5), 9, LAPTOP, 'up')).toEqual({ side: 'up', window: { x: 600, y: -300 } });
  });

  it('needs the room of a full-size menu when only the character is smaller', () => {
    // 위로는 162px, 아래로는 46px 모자란다: 메뉴까지 줄였을 때(바로 위)와 달리 비켜야 한다.
    expect(placeMenu({ x: 600, y: -300 }, scaleOf(0.5, 1), 9, LAPTOP, 'up')).toEqual({
      side: 'down',
      window: { x: 600, y: -346 },
    });
  });

  it('needs less room when only the menu is smaller', () => {
    expect(placeMenu({ x: 600, y: -300 }, scaleOf(1, 0.5), 9, LAPTOP, 'up')).toEqual({
      side: 'down',
      window: { x: 600, y: -300 },
    });
  });

  it('treats more chips than the menu can hold as the largest menu', () => {
    expect(placeMenu({ x: 800, y: 0 }, even(1), 40, AREA, 'up')).toEqual(placeMenu({ x: 800, y: 0 }, even(1), 10, AREA, 'up'));
  });

  it('does nothing for an empty menu', () => {
    expect(placeMenu({ x: -232, y: -532 }, even(1), 0, AREA, 'down')).toEqual({ side: 'down', window: { x: -232, y: -532 } });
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
  /** 캐릭터와 메뉴의 크기를 따로 고른 모든 경우 */
  const SCALES: PetScale[] = FACTORS.flatMap((character) => FACTORS.map((menu) => scaleOf(character, menu)));
  const inside = (rect: { x: number; y: number; width: number; height: number }, area: typeof AREA): boolean =>
    rect.x >= area.x &&
    rect.y >= area.y &&
    rect.x + rect.width <= area.x + area.width &&
    rect.y + rect.height <= area.y + area.height;
  const cases = AREAS.flatMap((area) =>
    SCALES.flatMap((scale) => {
      const points: { x: number; y: number }[] = [];
      for (let x = area.x - 700; x <= area.x + area.width + 200; x += 173) {
        for (let y = area.y - 900; y <= area.y + area.height + 200; y += 97) points.push({ x, y });
      }
      return points.map((point) => ({ area, scale, point }));
    }),
  );

  it('always brings the whole character inside, in whole pixels, and settling twice changes nothing', () => {
    for (const { area, scale, point } of cases) {
      const settled = settlePet(point, scale, area);

      expect(inside(keepRectOf(settled, scale), area)).toBe(true);
      expect(Number.isInteger(settled.x) && Number.isInteger(settled.y)).toBe(true);
      expect(settlePet(settled, scale, area)).toEqual(settled);
    }
  });

  it('never moves the character off the display to make room for the menu', () => {
    for (const { area, scale, point } of cases) {
      const rest = settlePet(point, scale, area);
      for (const chips of [1, 4, 9, 10]) {
        for (const prefer of ['up', 'down'] as const) {
          const placed = placeMenu(rest, scale, chips, area, prefer);

          expect(inside(keepRectOf(placed.window, scale), area)).toBe(true);
          expect(Number.isInteger(placed.window.x) && Number.isInteger(placed.window.y)).toBe(true);
          // 메뉴를 열고 닫아도 캐릭터가 옆으로 움직이지 않는다.
          expect(placed.window.x).toBe(rest.x);
          // 한 번 정한 쪽은 그 자리에서 다시 물어도 그대로다(열려 있는 메뉴가 뒤집히지 않는다).
          expect(placeMenu(rest, scale, chips, area, placed.side).side).toBe(placed.side);
        }
      }
    }
  });
});

describe('clipPetWindow', () => {
  // 위에 두 대(왼쪽, 오른쪽), 그 아래 가운데에 한 대: 세 디스플레이가 한곳에서 만난다.
  const TOP_LEFT_DISPLAY = { x: -1280, y: -1440, width: 2560, height: 1440 };
  const TOP_RIGHT_DISPLAY = { x: 1280, y: -1440, width: 2560, height: 1440 };
  const BOTTOM_DISPLAY = { x: 0, y: 0, width: 2560, height: 1440 };
  const overlap = (a: { x: number; y: number; width: number; height: number }, b: typeof a): number => {
    const width = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
    const height = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
    return width > 0 && height > 0 ? width * height : 0;
  };

  it('leaves the window whole when there is nothing to clip to', () => {
    expect(clipPetWindow({ x: 100.4, y: -200.6 }, null)).toEqual({
      bounds: { x: 100, y: -201, ...PET_WINDOW_SIZE },
      cut: { x: 0, y: 0 },
    });
  });

  it('leaves a window that is already inside the display untouched', () => {
    const display = { x: 0, y: 0, width: 2560, height: 1440 };

    expect(clipPetWindow({ x: 500, y: 100 }, display)).toEqual({
      bounds: { x: 500, y: 100, ...PET_WINDOW_SIZE },
      cut: { x: 0, y: 0 },
    });
  });

  it('cuts off what sticks out to the left and above, and reports how far the content moved', () => {
    const frame = clipPetWindow({ x: -188, y: -532 }, BOTTOM_DISPLAY);

    expect(frame).toEqual({
      bounds: { x: 0, y: 0, width: PET_WINDOW_SIZE.width - 188, height: PET_WINDOW_SIZE.height - 532 },
      cut: { x: 188, y: 532 },
    });
  });

  it('cuts off what sticks out to the right and below without moving the content', () => {
    const frame = clipPetWindow({ x: 2560 - 372, y: 1440 - 692 }, BOTTOM_DISPLAY);

    expect(frame).toEqual({ bounds: { x: 2560 - 372, y: 1440 - 692, width: 372, height: 692 }, cut: { x: 0, y: 0 } });
  });

  it('keeps the character at the same place on screen after the cut', () => {
    const window = { x: -188, y: -532 };
    const frame = clipPetWindow(window, BOTTOM_DISPLAY);
    const anchor = petAnchorAt(frame.cut);

    expect({ x: frame.bounds.x + anchor.x, y: frame.bounds.y + anchor.y }).toEqual({
      x: window.x + PET_ANCHOR.x,
      y: window.y + PET_ANCHOR.y,
    });
  });

  it('keeps the whole window on the display of the character where three displays meet', () => {
    // 위 오른쪽 디스플레이의 왼쪽 아래 구석에서 쉬는 캐릭터: 온전한 창은 아래 디스플레이에 가장 많이 걸친다.
    const window = settlePet({ x: 1000, y: -400 }, even(1), TOP_RIGHT_DISPLAY);
    const full = { ...window, ...PET_WINDOW_SIZE };
    expect(overlap(full, BOTTOM_DISPLAY)).toBeGreaterThan(overlap(full, TOP_RIGHT_DISPLAY));

    const { bounds } = clipPetWindow(window, TOP_RIGHT_DISPLAY);

    expect(overlap(bounds, TOP_RIGHT_DISPLAY)).toBe(bounds.width * bounds.height);
    expect(overlap(bounds, BOTTOM_DISPLAY)).toBe(0);
    expect(overlap(bounds, TOP_LEFT_DISPLAY)).toBe(0);
    // 캐릭터와 메뉴의 폭은 잘리지 않는다.
    expect(overlap(keepRectOf(window, even(1)), bounds)).toBe(keepRectOf(window, even(1)).width * keepRectOf(window, even(1)).height);
  });

  it('does not clip when the window is off the display altogether', () => {
    expect(clipPetWindow({ x: 5000, y: 5000 }, BOTTOM_DISPLAY)).toEqual({
      bounds: { x: 5000, y: 5000, ...PET_WINDOW_SIZE },
      cut: { x: 0, y: 0 },
    });
  });
});

describe('normalizePetCut', () => {
  it('reads a cut inside the window', () => {
    expect(normalizePetCut({ x: 188, y: 532 })).toEqual({ x: 188, y: 532 });
  });

  it('falls back to no cut for anything else', () => {
    for (const value of [null, undefined, 3, 'x', {}, { x: 1 }, { x: -1, y: 0 }, { x: 0.5, y: 0 }, { x: 0, y: 99_999 }]) {
      expect(normalizePetCut(value)).toEqual({ x: 0, y: 0 });
    }
  });
});
