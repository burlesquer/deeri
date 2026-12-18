import { describe, expect, it } from 'vitest';
import { clampToArea, defaultPosition, fitPanelBounds, resolvePosition, viewerBounds, type Rect } from './geometry';

const SIZE = { width: 200, height: 500 };
const PRIMARY: Rect = { x: 0, y: 0, width: 1920, height: 1040 };
const SECOND: Rect = { x: 1920, y: 0, width: 1280, height: 984 };

describe('pet window geometry', () => {
  it('starts at the bottom-right of the primary work area', () => {
    expect(defaultPosition(SIZE, PRIMARY)).toEqual({ x: 1920 - 200 - 24, y: 540 });
  });

  it('clamps a position so the whole window stays inside the area', () => {
    expect(clampToArea({ x: -50, y: 900 }, SIZE, PRIMARY)).toEqual({ x: 0, y: 540 });
    expect(clampToArea({ x: 1900, y: -10 }, SIZE, PRIMARY)).toEqual({ x: 1720, y: 0 });
  });

  it('uses the default when nothing was saved', () => {
    expect(resolvePosition(null, SIZE, [PRIMARY], PRIMARY)).toEqual(defaultPosition(SIZE, PRIMARY));
  });

  it('keeps a saved position on a second display', () => {
    expect(resolvePosition({ x: 2500, y: 100 }, SIZE, [PRIMARY, SECOND], PRIMARY)).toEqual({ x: 2500, y: 100 });
  });

  it('falls back to the default when the saved display is gone', () => {
    expect(resolvePosition({ x: 2500, y: 100 }, SIZE, [PRIMARY], PRIMARY)).toEqual(
      defaultPosition(SIZE, PRIMARY),
    );
  });

  it('pulls a partly visible window back into the display it overlaps most', () => {
    expect(resolvePosition({ x: 1850, y: 800 }, SIZE, [PRIMARY, SECOND], PRIMARY)).toEqual({ x: 1920, y: 484 });
  });
});

describe('fitPanelBounds', () => {
  const LIMITS = { min: 320, max: 720 };
  const BOUNDS: Rect = { x: 700, y: 200, width: 460, height: 660 };

  it('shrinks the window to the content height, keeping its position and width', () => {
    expect(fitPanelBounds(412, BOUNDS, PRIMARY, LIMITS)).toEqual({ x: 700, y: 200, width: 460, height: 412 });
  });

  it('rounds fractional content heights up so nothing is cut off', () => {
    expect(fitPanelBounds(412.2, BOUNDS, PRIMARY, LIMITS).height).toBe(413);
  });

  it('never goes below the minimum or above the maximum', () => {
    expect(fitPanelBounds(90, BOUNDS, PRIMARY, LIMITS).height).toBe(320);
    expect(fitPanelBounds(2000, BOUNDS, PRIMARY, LIMITS).height).toBe(720);
  });

  it('is limited by a short work area', () => {
    const short: Rect = { x: 0, y: 0, width: 1280, height: 600 };

    expect(fitPanelBounds(700, { ...BOUNDS, y: 0 }, short, LIMITS)).toMatchObject({ y: 0, height: 600 });
  });

  it('moves the window up when growing would push it below the work area', () => {
    const low: Rect = { ...BOUNDS, y: 600, height: 320 };

    expect(fitPanelBounds(700, low, PRIMARY, LIMITS)).toEqual({ x: 700, y: 340, width: 460, height: 700 });
  });
});

describe('viewerBounds', () => {
  const WANTED = { width: 1040, height: 900 };

  it('sits in the middle of the work area', () => {
    expect(viewerBounds(PRIMARY, WANTED)).toEqual({ x: 440, y: 70, width: 1040, height: 900 });
    expect(viewerBounds(PRIMARY, { width: 1040, height: 600 })).toEqual({ x: 440, y: 220, width: 1040, height: 600 });
  });

  it('shrinks to a small work area instead of overflowing it', () => {
    const laptop: Rect = { x: 0, y: 0, width: 1024, height: 720 };

    expect(viewerBounds(laptop, WANTED)).toEqual({ x: 0, y: 0, width: 1024, height: 720 });
  });

  it('stays on the display the panel is on', () => {
    expect(viewerBounds(SECOND, WANTED)).toEqual({ x: 2040, y: 42, width: 1040, height: 900 });
  });
});
