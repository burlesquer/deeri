import { CHARACTER_PARTS } from '@deeri/shared';
import { describe, expect, it } from 'vitest';
import {
  ARMBAND_COLOURS,
  ARMBAND_KINDS,
  armbandColours,
  armbandGrid,
  armbandsFor,
  armbandSides,
  ARMBAND_STACK_ROWS,
  layoutArmbands,
  MAX_ARMBANDS,
  NO_ARMBANDS,
} from './armbands';
import { BODIES } from './bodies';
import { BODY_ROWS, SPRITE_COLUMNS } from './grid';
import { ARMBAND_COLUMNS } from './parts';

/** 지금의 세 역할 색에, 네 번째 자리까지 채워 보는 색 하나 */
const FOUR = ['Y', 'G', 'B', 'G'];
const upTo = (count: number): string[] => FOUR.slice(0, count);

describe('armbandsFor / armbandColours', () => {
  it('gives no armband without a team', () => {
    expect(armbandsFor(null)).toEqual(NO_ARMBANDS);
    expect(armbandsFor(undefined)).toEqual(NO_ARMBANDS);
    expect(armbandColours(NO_ARMBANDS)).toEqual([]);
  });

  const colours = (role: 'admin' | 'member', welfareManager: boolean, assetManager: boolean): string[] =>
    armbandColours(armbandsFor({ role, welfareManager, assetManager, parkingManager: false }));

  it('orders the roles admin first, then welfare, then asset', () => {
    expect(ARMBAND_KINDS).toEqual(['admin', 'welfare', 'asset', 'parking']);
    expect(ARMBAND_COLOURS).toEqual({ admin: 'Y', welfare: 'G', asset: 'B', parking: 'P' });
    expect(colours('admin', true, true)).toEqual(['Y', 'G', 'B']);
    expect(colours('admin', true, false)).toEqual(['Y', 'G']);
    expect(colours('admin', false, true)).toEqual(['Y', 'B']);
    expect(colours('member', true, true)).toEqual(['G', 'B']);
    expect(colours('admin', false, false)).toEqual(['Y']);
    expect(colours('member', true, false)).toEqual(['G']);
    expect(colours('member', false, true)).toEqual(['B']);
    expect(colours('member', false, false)).toEqual([]);
  });

  it('reads the asset manager flag into its own armband', () => {
    expect(armbandsFor({ role: 'member', welfareManager: false, assetManager: true, parkingManager: false })).toEqual({ admin: false, welfare: false, asset: true, parking: false });
    expect(NO_ARMBANDS).toEqual({ admin: false, welfare: false, asset: false, parking: false });
  });
});

describe('armbandSides', () => {
  it('fills by count: left only, one each, two on the left, two on each side', () => {
    expect(armbandSides([])).toEqual({ left: [], right: [] });
    expect(armbandSides(['G'])).toEqual({ left: ['G'], right: [] });
    expect(armbandSides(['Y', 'G'])).toEqual({ left: ['Y'], right: ['G'] });
    expect(armbandSides(['Y', 'G', 'W'])).toEqual({ left: ['Y', 'G'], right: ['W'] });
    expect(armbandSides(['Y', 'G', 'W', 'K'])).toEqual({ left: ['Y', 'G'], right: ['W', 'K'] });
  });

  it('ignores anything past the fourth', () => {
    expect(MAX_ARMBANDS).toBe(4);
    expect(armbandSides([...FOUR, 'Y'])).toEqual({ left: ['Y', 'G'], right: ['B', 'G'] });
  });
});

describe('armbandGrid', () => {
  it('draws a single band as the four-row band, mirrored on the right', () => {
    expect(armbandGrid('left', ['Y'])).toEqual(['KKKK', 'YYKY', 'YYKY', 'KKKK']);
    expect(armbandGrid('left', ['G'])).toEqual(['KKKK', 'GGKG', 'GGKG', 'KKKK']);
    expect(armbandGrid('right', ['G'])).toEqual(['KKKK', 'GKGG', 'GKGG', 'KKKK']);
    expect(armbandGrid('left', ['B'])).toEqual(['KKKK', 'BBKB', 'BBKB', 'KKKK']);
    expect(armbandGrid('right', ['B'])).toEqual(['KKKK', 'BKBB', 'BKBB', 'KKKK']);
  });

  it('draws two bands as a five-row stack that shares its borders, first on top', () => {
    expect(armbandGrid('left', ['Y', 'G'])).toEqual(['KKKK', 'YYKY', 'KKKK', 'GGKG', 'KKKK']);
    expect(armbandGrid('right', ['Y', 'G'])).toEqual(['KKKK', 'YKYY', 'KKKK', 'GKGG', 'KKKK']);
  });

  it('draws nothing for an empty side', () => {
    expect(armbandGrid('left', [])).toBeNull();
  });
});

describe('layoutArmbands', () => {
  const anchors = { ax: 2, ay: 10, wx: 10, wy: 10 };

  it('puts a lone band on the left, whichever role it is', () => {
    expect(layoutArmbands(['G'], anchors)).toEqual([{ side: 'left', x: 2, y: 10, rows: ['KKKK', 'GGKG', 'GGKG', 'KKKK'] }]);
    expect(layoutArmbands(['Y'], anchors)).toEqual([{ side: 'left', x: 2, y: 10, rows: ['KKKK', 'YYKY', 'YYKY', 'KKKK'] }]);
  });

  it('keeps the two-band look: first on the left, second mirrored on the right, at the anchors', () => {
    expect(layoutArmbands(['Y', 'G'], anchors)).toEqual([
      { side: 'left', x: 2, y: 10, rows: ['KKKK', 'YYKY', 'YYKY', 'KKKK'] },
      { side: 'right', x: 10, y: 10, rows: ['KKKK', 'GKGG', 'GKGG', 'KKKK'] },
    ]);
  });

  it('stacks the first two on the left one row higher when there are three: admin, welfare, then asset alone on the right', () => {
    const allThree = armbandColours({ admin: true, welfare: true, asset: true, parking: false });

    expect(allThree).toEqual(upTo(3));
    expect(layoutArmbands(allThree, anchors)).toEqual([
      { side: 'left', x: 2, y: 9, rows: ['KKKK', 'YYKY', 'KKKK', 'GGKG', 'KKKK'] },
      { side: 'right', x: 10, y: 10, rows: ['KKKK', 'BKBB', 'BKBB', 'KKKK'] },
    ]);
  });

  it('wears two of the three roles one on each arm, in role order', () => {
    expect(layoutArmbands(['Y', 'B'], anchors).map((band) => band.rows[1])).toEqual(['YYKY', 'BKBB']);
    expect(layoutArmbands(['G', 'B'], anchors).map((band) => band.rows[1])).toEqual(['GGKG', 'BKBB']);
  });

  it('stacks both sides one row higher when there are four', () => {
    expect(layoutArmbands(upTo(4), anchors)).toEqual([
      { side: 'left', x: 2, y: 9, rows: ['KKKK', 'YYKY', 'KKKK', 'GGKG', 'KKKK'] },
      { side: 'right', x: 10, y: 9, rows: ['KKKK', 'BKBB', 'KKKK', 'GKGG', 'KKKK'] },
    ]);
  });

  it('places nothing without armbands', () => {
    expect(layoutArmbands([], anchors)).toEqual([]);
  });
});

/** 눈(ey, ey+1 두 행)과 입(눈 아래부터 목 장식 전까지, 가운데 열의 검은 칸)의 좌표 */
function facePixels(body: (typeof BODIES)[number]): Set<string> {
  const pixels = new Set<string>();
  for (let x = 0; x < SPRITE_COLUMNS; x += 1) {
    pixels.add(`${x},${body.ey}`);
    pixels.add(`${x},${body.ey + 1}`);
  }
  for (let y = body.ey + 2; y < body.ny; y += 1) {
    for (let x = 5; x <= 10; x += 1) {
      if (body.rows[y]?.[x] === 'K') pixels.add(`${x},${y}`);
    }
  }
  return pixels;
}

describe.each(BODIES.map((body, index) => [CHARACTER_PARTS.body[index], body] as const))('armbands on %s', (_name, body) => {
  it.each([1, 2, 3, 4])('keeps every placement of %i band(s) inside the body grid', (count) => {
    for (const band of layoutArmbands(upTo(count), body)) {
      expect(band.x).toBeGreaterThanOrEqual(0);
      expect(band.x + ARMBAND_COLUMNS).toBeLessThanOrEqual(SPRITE_COLUMNS);
      expect(band.y).toBeGreaterThanOrEqual(0);
      expect(band.y + band.rows.length).toBeLessThanOrEqual(BODY_ROWS);
    }
  });

  it.each([1, 2, 3, 4])('never covers an eye or mouth pixel with %i band(s)', (count) => {
    const face = facePixels(body);

    for (const band of layoutArmbands(upTo(count), body)) {
      for (let dy = 0; dy < band.rows.length; dy += 1) {
        for (let dx = 0; dx < ARMBAND_COLUMNS; dx += 1) {
          expect(face.has(`${band.x + dx},${band.y + dy}`)).toBe(false);
        }
      }
    }
  });

  it.each([1, 2, 3, 4])('keeps every placement of %i band(s) on the body outline, left and right halves apart', (count) => {
    for (const band of layoutArmbands(upTo(count), body)) {
      const touchesBody = body.rows
        .slice(band.y, band.y + band.rows.length)
        .some((row) => row.slice(band.x, band.x + ARMBAND_COLUMNS).includes('K'));

      expect(touchesBody).toBe(true);
      if (band.side === 'left') expect(band.x + ARMBAND_COLUMNS).toBeLessThanOrEqual(SPRITE_COLUMNS / 2);
      else expect(band.x).toBeGreaterThanOrEqual(SPRITE_COLUMNS / 2);
    }
  });

  it('starts the stacked band one row above the single band', () => {
    const [single] = layoutArmbands(upTo(1), body);
    const [stack] = layoutArmbands(upTo(3), body);

    expect(stack?.y).toBe((single?.y ?? 0) - 1);
    expect(stack?.rows).toHaveLength(ARMBAND_STACK_ROWS);
  });
});
