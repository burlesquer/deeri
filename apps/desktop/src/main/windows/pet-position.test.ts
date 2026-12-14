import { describe, expect, it } from 'vitest';
import { keepRectOf, PET_BODY_SIZE, PET_BUBBLE_ROOM } from '../../common/pet-layout';
import type { Rect } from './geometry';
import { resolvePetWindow } from './pet-position';

const PRIMARY: Rect = { x: 0, y: 0, width: 1920, height: 1040 };
const SECOND: Rect = { x: 1920, y: 0, width: 1280, height: 984 };
/** 처음 자리: 몸통 상자가 작업 영역의 오른쪽 아래(가장자리에서 24px) */
const DEFAULT_WINDOW = { x: 1920 - PET_BODY_SIZE.width - 24 - PET_BUBBLE_ROOM, y: 1040 - PET_BODY_SIZE.height };

describe('resolvePetWindow', () => {
  it('starts at the bottom-right of the primary display when nothing was saved', () => {
    expect(resolvePetWindow(null, 1, [PRIMARY], PRIMARY)).toEqual(DEFAULT_WINDOW);
  });

  it('shows the character where an older version saved it', () => {
    expect(resolvePetWindow({ x: 1000, y: 348 }, 1, [PRIMARY], PRIMARY)).toEqual({ x: 1000 - PET_BUBBLE_ROOM, y: 348 });
  });

  it('keeps a pet that was left at the top of the screen', () => {
    const window = resolvePetWindow({ x: 1000, y: -532 }, 1, [PRIMARY], PRIMARY);

    expect(window).toEqual({ x: 1000 - PET_BUBBLE_ROOM, y: -532 });
    expect(keepRectOf(window, 1).y).toBe(PRIMARY.y);
  });

  it('keeps a saved position on a second display', () => {
    expect(resolvePetWindow({ x: 2500, y: 100 }, 1, [PRIMARY, SECOND], PRIMARY)).toEqual({ x: 2500 - PET_BUBBLE_ROOM, y: 100 });
  });

  it('falls back to the default when the saved display is gone', () => {
    expect(resolvePetWindow({ x: 2500, y: 100 }, 1, [PRIMARY], PRIMARY)).toEqual(DEFAULT_WINDOW);
  });

  it('pulls a character that is partly off its display back inside', () => {
    // 캐릭터가 주 화면의 오른쪽 가장자리에 걸쳐 있다: 더 많이 겹친 주 화면 안으로 들어온다.
    const window = resolvePetWindow({ x: 1920 - 104 - 30, y: 100 }, 1, [PRIMARY, SECOND], PRIMARY);
    const keep = keepRectOf(window, 1);

    expect(keep.x + keep.width).toBe(PRIMARY.width);
  });

  it('is still on screen where the work area is shorter than the old window', () => {
    const short: Rect = { x: 0, y: 0, width: 1280, height: 600 };
    const keep = keepRectOf(resolvePetWindow(null, 1, [short], short), 1);

    expect(keep.y).toBeGreaterThanOrEqual(0);
    expect(keep.y + keep.height).toBeLessThanOrEqual(600);
  });
});
