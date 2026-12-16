import { describe, expect, it } from 'vitest';
import { keepRectOf, PET_BODY_SIZE, PET_BUBBLE_ROOM, settlePet } from '../../common/pet-layout';
import type { PetScale } from '../../common/pet-zoom';
import type { Rect } from './geometry';
import { dragPetWindow, isPetWindowResized, resolvePetWindow } from './pet-position';

const PRIMARY: Rect = { x: 0, y: 0, width: 1920, height: 1040 };
const SECOND: Rect = { x: 1920, y: 0, width: 1280, height: 984 };
/** 캐릭터와 메뉴가 같은 배율 */
const even = (factor: number): PetScale => ({ character: factor, menu: factor }) as PetScale;
/** 처음 자리: 몸통 상자가 작업 영역의 오른쪽 아래(가장자리에서 24px) */
const DEFAULT_WINDOW = { x: 1920 - PET_BODY_SIZE.width - 24 - PET_BUBBLE_ROOM, y: 1040 - PET_BODY_SIZE.height };

describe('dragPetWindow', () => {
  const BOTH = [PRIMARY, SECOND];

  it('follows the cursor while the character is inside one display', () => {
    expect(dragPetWindow({ x: 700, y: 100 }, even(1), BOTH, PRIMARY)).toEqual({ x: 700, y: 100 });
  });

  it('stops where the pet may rest at an outer edge, so it does not spring back on release', () => {
    const target = { x: -900, y: -900 };

    expect(dragPetWindow(target, even(1), BOTH, PRIMARY)).toEqual(settlePet(target, even(1), PRIMARY));
  });

  it('keeps following the cursor across the seam between two displays', () => {
    // 캐릭터(와 메뉴 폭)가 두 화면에 걸쳐 있다: 어느 한쪽에 붙잡지 않는다.
    const straddling = [1920 - 376 + 10, 1920 - 280, 1920 - 188 - 10].map((x) => ({ x, y: 100 }));

    for (const target of straddling) expect(dragPetWindow(target, even(1), BOTH, PRIMARY)).toEqual(target);
  });

  it('moves smoothly all the way from one display onto the next', () => {
    let last = dragPetWindow({ x: 1300, y: 100 }, even(1), BOTH, PRIMARY).x;
    for (let x = 1301; x <= 2200; x += 1) {
      const next = dragPetWindow({ x, y: 100 }, even(1), BOTH, x < 1640 ? PRIMARY : SECOND).x;

      expect(next - last).toBeLessThanOrEqual(1);
      expect(next).toBeGreaterThanOrEqual(last);
      last = next;
    }
    expect(last).toBe(2200);
  });

  it('holds the pet inside the nearest display when it is dragged past every display', () => {
    const target = { x: 9000, y: 100 };

    expect(dragPetWindow(target, even(1), BOTH, SECOND)).toEqual(settlePet(target, even(1), SECOND));
  });

  it('stops at the edge of the display the pet is on, not of the nearest one it was given', () => {
    // 왼쪽으로 반쯤 나갔다: 걸친 화면은 PRIMARY 하나다. nearest로 다른 화면을 줘도 PRIMARY에서 멈춘다.
    expect(dragPetWindow({ x: -300, y: 100 }, even(1), BOTH, SECOND)).toEqual({ x: -188, y: 100 });
    expect(dragPetWindow({ x: -300, y: 100 }, even(0.5), BOTH, SECOND)).toEqual({ x: -234, y: 100 });
  });

  it('keeps following across the seam at a smaller size too', () => {
    // 크기 0.5에서 캐릭터 둘레는 창의 x+234..x+328이다: 1880..1974로 두 화면에 걸친다.
    const target = { x: 1920 - 234 - 40, y: 100 };

    expect(dragPetWindow(target, even(0.5), BOTH, PRIMARY)).toEqual(target);
  });

  it('holds the pet on the nearest display while it crosses a gap between displays', () => {
    const FAR: Rect = { x: 2400, y: 0, width: 1280, height: 984 };
    // 캐릭터 둘레가 2020..2208: 두 화면 사이의 빈 곳이라 어느 화면에도 닿지 않는다.
    const target = { x: 2020 - 188, y: 100 };

    expect(dragPetWindow(target, even(1), [PRIMARY, FAR], PRIMARY)).toEqual({ x: 1920 - 376, y: 100 });
    expect(dragPetWindow(target, even(1), [PRIMARY, FAR], FAR)).toEqual({ x: 2400 - 188, y: 100 });
  });

  it('stays on the taller display below the bottom of a shorter neighbour', () => {
    // 캐릭터 둘레가 x 1830..2018, y 992..1152: 옆 화면(높이 984)보다 아래라 PRIMARY에만 닿는다.
    const target = { x: 1920 - 188 - 90, y: 460 };

    expect(dragPetWindow(target, even(1), BOTH, SECOND)).toEqual({ x: 1920 - 376, y: 1040 - 692 });
  });

  it('stops where a full-size menu still fits beside a smaller character', () => {
    const scale = { character: 0.5, menu: 1 } as PetScale;

    expect(dragPetWindow({ x: -900, y: 100 }, scale, BOTH, PRIMARY)).toEqual({ x: -188, y: 100 });
  });

  it('follows the pet size', () => {
    expect(dragPetWindow({ x: -900, y: 100 }, even(0.5), BOTH, PRIMARY)).toEqual(settlePet({ x: -900, y: 100 }, even(0.5), PRIMARY));
  });
});

describe('resolvePetWindow', () => {
  it('starts at the bottom-right of the primary display when nothing was saved', () => {
    expect(resolvePetWindow(null, even(1), [PRIMARY], PRIMARY)).toEqual(DEFAULT_WINDOW);
  });

  it('shows the character where an older version saved it', () => {
    expect(resolvePetWindow({ x: 1000, y: 348 }, even(1), [PRIMARY], PRIMARY)).toEqual({ x: 1000 - PET_BUBBLE_ROOM, y: 348 });
  });

  it('keeps a pet that was left at the top of the screen', () => {
    const window = resolvePetWindow({ x: 1000, y: -532 }, even(1), [PRIMARY], PRIMARY);

    expect(window).toEqual({ x: 1000 - PET_BUBBLE_ROOM, y: -532 });
    expect(keepRectOf(window, even(1)).y).toBe(PRIMARY.y);
  });

  it('keeps a saved position on a second display', () => {
    expect(resolvePetWindow({ x: 2500, y: 100 }, even(1), [PRIMARY, SECOND], PRIMARY)).toEqual({ x: 2500 - PET_BUBBLE_ROOM, y: 100 });
  });

  it('falls back to the default when the saved display is gone', () => {
    expect(resolvePetWindow({ x: 2500, y: 100 }, even(1), [PRIMARY], PRIMARY)).toEqual(DEFAULT_WINDOW);
  });

  it('pulls a character that is partly off its display back inside', () => {
    // 캐릭터가 주 화면의 오른쪽 가장자리에 걸쳐 있다: 더 많이 겹친 주 화면 안으로 들어온다.
    const window = resolvePetWindow({ x: 1920 - 104 - 30, y: 100 }, even(1), [PRIMARY, SECOND], PRIMARY);
    const keep = keepRectOf(window, even(1));

    expect(keep.x + keep.width).toBe(PRIMARY.width);
  });

  it('is still on screen where the work area is shorter than the old window', () => {
    const short: Rect = { x: 0, y: 0, width: 1280, height: 600 };
    const keep = keepRectOf(resolvePetWindow(null, even(1), [short], short), even(1));

    expect(keep.y).toBeGreaterThanOrEqual(0);
    expect(keep.y + keep.height).toBeLessThanOrEqual(600);
  });
});

describe('isPetWindowResized', () => {
  const REQUESTED = { width: 560, height: 1220 };

  it('accepts the requested size', () => {
    expect(isPetWindowResized({ width: 560, height: 1220 }, REQUESTED)).toBe(false);
  });

  it('accepts a one-pixel difference from display scaling', () => {
    expect(isPetWindowResized({ width: 560, height: 1221 }, REQUESTED)).toBe(false);
    expect(isPetWindowResized({ width: 559, height: 1219 }, REQUESTED)).toBe(false);
  });

  it('reports a window the system shrank to the screen height', () => {
    expect(isPetWindowResized({ width: 560, height: 1040 }, REQUESTED)).toBe(true);
  });

  it('reports a difference of two pixels or more in either direction', () => {
    expect(isPetWindowResized({ width: 562, height: 1220 }, REQUESTED)).toBe(true);
    expect(isPetWindowResized({ width: 560, height: 1218 }, REQUESTED)).toBe(true);
  });
});
