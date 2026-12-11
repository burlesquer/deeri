import { WELFARE_LIMITS } from '@deeri/shared';
import { describe, expect, it } from 'vitest';
import {
  beginStroke,
  canBeginStroke,
  canSubmitSignature,
  extendStroke,
  toCanvasPoint,
  toRatioPoint,
  type Strokes,
} from './signature';

describe('toRatioPoint', () => {
  const box = { left: 100, top: 50, width: 800, height: 2000 };

  it('maps a pointer position to 0..1 of the image', () => {
    expect(toRatioPoint(100, 50, box)).toEqual({ x: 0, y: 0 });
    expect(toRatioPoint(900, 2050, box)).toEqual({ x: 1, y: 1 });
    expect(toRatioPoint(500, 1050, box)).toEqual({ x: 0.5, y: 0.5 });
  });

  it('gives the same ratio for the same spot after the viewer is scrolled', () => {
    // 600px 내려 스크롤하면 이미지의 top이 그만큼 올라가고, 같은 자리의 화면 좌표도 그만큼 올라간다.
    const scrolled = { ...box, top: box.top - 600 };

    expect(toRatioPoint(300, 1250, box)).toEqual(toRatioPoint(300, 650, scrolled));
  });

  it('gives the same ratio when the image is shown at another size', () => {
    const half = { left: 0, top: 0, width: 400, height: 1000 };

    expect(toRatioPoint(100, 250, half)).toEqual(toRatioPoint(300, 550, box));
  });

  it('pins points outside the image to its edge', () => {
    expect(toRatioPoint(0, 0, box)).toEqual({ x: 0, y: 0 });
    expect(toRatioPoint(5000, 9000, box)).toEqual({ x: 1, y: 1 });
  });

  it('does not divide by zero before the image is laid out', () => {
    expect(toRatioPoint(10, 10, { left: 0, top: 0, width: 0, height: 0 })).toEqual({ x: 0, y: 0 });
  });
});

describe('toCanvasPoint', () => {
  it('scales a ratio point to the drawing surface, and round-trips with toRatioPoint', () => {
    const size = { width: 640, height: 1600 };
    const point = toRatioPoint(160, 400, { left: 0, top: 0, ...size });

    expect(toCanvasPoint({ x: 0.5, y: 0.25 }, size)).toEqual({ x: 320, y: 400 });
    expect(toCanvasPoint(point, size)).toEqual({ x: 160, y: 400 });
  });
});

describe('strokes', () => {
  const a = { x: 0.1, y: 0.1 };
  const b = { x: 0.2, y: 0.2 };

  it('starts a stroke and extends the current one without touching earlier strokes', () => {
    const first = beginStroke([], a);
    const drawn = extendStroke(first, b);
    const second = extendStroke(beginStroke(drawn, b), a);

    expect(first).toEqual([[a]]);
    expect(drawn).toEqual([[a, b]]);
    expect(second).toEqual([
      [a, b],
      [b, a],
    ]);
    // 원본은 그대로다.
    expect(first).toEqual([[a]]);
  });

  it('ignores a repeated point and a move before any stroke began', () => {
    const first = beginStroke([], a);

    expect(extendStroke(first, a)).toBe(first);
    expect(extendStroke([], a)).toEqual([]);
  });

  it('stops adding points at the per-stroke limit', () => {
    const full: Strokes = [Array.from({ length: WELFARE_LIMITS.signaturePointsMax }, (_, index) => ({ x: index / 4000, y: 0 }))];

    expect(extendStroke(full, b)).toBe(full);
  });

  it('stops starting strokes at the stroke limit', () => {
    const full: Strokes = Array.from({ length: WELFARE_LIMITS.signatureStrokesMax }, () => [a]);

    expect(canBeginStroke(full)).toBe(false);
    expect(beginStroke(full, b)).toBe(full);
    expect(canBeginStroke([[a]])).toBe(true);
  });
});

describe('canSubmitSignature', () => {
  it('needs at least one stroke', () => {
    expect(canSubmitSignature([])).toBe(false);
    expect(canSubmitSignature([[{ x: 0.5, y: 0.5 }]])).toBe(true);
  });

  it('rejects points outside 0..1', () => {
    expect(canSubmitSignature([[{ x: 1.2, y: 0.5 }]])).toBe(false);
  });
});
