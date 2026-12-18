import { CHARACTER_PARTS, DEFAULT_CHARACTER, type Character } from '@deeri/shared';
import { describe, expect, it } from 'vitest';
import { BODIES } from './bodies';
import { armbandsFor, composeCharacter, NO_ARMBANDS, type ArmbandFlags } from './compose';
import { ACCENT, ASSET, BODY_ROWS, CANVAS_ROWS, gridToPaths, INK, PAPER, SPRITE_COLUMNS, validateGrid, WELFARE } from './grid';
import { ICON_SIZE, ICONS } from './icons';
import {
  ARMBAND_BADGE,
  ARMBAND_BADGE_ASSET,
  ARMBAND_BADGE_WELFARE,
  ARMBAND_COLUMNS,
  ARMBAND_ROWS,
  FACE_ROWS,
  FACES,
  HAT_ROWS,
  HATS,
  NECK_ROWS,
  NECKS,
} from './parts';

const BOTH: ArmbandFlags = { admin: true, welfare: true, asset: false, parking: false, report: false };
const ADMIN_ONLY: ArmbandFlags = { admin: true, welfare: false, asset: false, parking: false, report: false };
const WELFARE_ONLY: ArmbandFlags = { admin: false, welfare: true, asset: false, parking: false, report: false };
const ASSET_ONLY: ArmbandFlags = { admin: false, welfare: false, asset: true, parking: false, report: false };
const ALL_THREE: ArmbandFlags = { admin: true, welfare: true, asset: true, parking: false, report: false };
const ARMBAND_COMBINATIONS: readonly ArmbandFlags[] = [
  NO_ARMBANDS,
  ADMIN_ONLY,
  WELFARE_ONLY,
  ASSET_ONLY,
  BOTH,
  { admin: true, welfare: false, asset: true, parking: false, report: false },
  { admin: false, welfare: true, asset: true, parking: false, report: false },
  ALL_THREE,
];

const allCharacters = (): Character[] =>
  CHARACTER_PARTS.body.flatMap((_b, body) =>
    CHARACTER_PARTS.hat.flatMap((_h, hat) =>
      CHARACTER_PARTS.face.flatMap((_f, face) =>
        CHARACTER_PARTS.neck.map((_n, neck) => ({ body, hat, face, neck })),
      ),
    ),
  );

describe('validateGrid', () => {
  it('returns the rows when every row has the expected size', () => {
    const rows = ['KW', '.K'];

    expect(validateGrid('ok', rows, 2, 2)).toBe(rows);
  });

  it('throws when a row has the wrong width', () => {
    expect(() => validateGrid('bad', ['KW', 'K'], 2, 2)).toThrow(/너비/);
  });

  it('throws when the row count is wrong', () => {
    expect(() => validateGrid('bad', ['KW'], 2, 2)).toThrow(/행 수/);
  });

  it('throws on a character outside the palette', () => {
    expect(() => validateGrid('bad', ['KX'], 2, 1)).toThrow(/알 수 없는 글자/);
  });
});

describe('gridToPaths', () => {
  it('merges horizontal runs of the same colour into one rectangle each', () => {
    const paths = gridToPaths(['KKW.', '.YY.']);

    expect(paths).toEqual([
      { fill: INK, d: 'M0 0h2v1h-2z' },
      { fill: PAPER, d: 'M2 0h1v1h-1z' },
      { fill: ACCENT, d: 'M1 1h2v1h-2z' },
    ]);
  });

  it('omits colours that do not appear', () => {
    expect(gridToPaths(['....'])).toEqual([]);
  });

  it('knows the welfare green as its own colour, distinct from the accent', () => {
    expect(gridToPaths(['GG'])).toEqual([{ fill: WELFARE, d: 'M0 0h2v1h-2z' }]);
    expect(WELFARE).not.toBe(ACCENT);
  });

  it('knows the asset blue as its own colour, distinct from the other two', () => {
    expect(gridToPaths(['BB'])).toEqual([{ fill: ASSET, d: 'M0 0h2v1h-2z' }]);
    expect(ASSET).toBe('#1a5fe0');
    expect([ACCENT, WELFARE]).not.toContain(ASSET);
  });
});

describe('part data', () => {
  it('has one entry per part name in CHARACTER_PARTS, in the same order', () => {
    expect(BODIES).toHaveLength(CHARACTER_PARTS.body.length);
    expect(HATS).toHaveLength(CHARACTER_PARTS.hat.length);
    expect(FACES).toHaveLength(CHARACTER_PARTS.face.length);
    expect(NECKS).toHaveLength(CHARACTER_PARTS.neck.length);
  });

  it('uses null only for the first ("없음") option of each accessory', () => {
    for (const list of [HATS, FACES, NECKS]) {
      expect(list[0]).toBeNull();
      expect(list.slice(1).every((rows) => rows !== null)).toBe(true);
    }
  });

  it.each(BODIES.map((body, index) => [CHARACTER_PARTS.body[index], body] as const))(
    'keeps the anchors of %s inside the canvas',
    (_name, body) => {
      // hat: 6 rows ending on the head-top row
      expect(body.ty).toBeGreaterThanOrEqual(0);
      expect(body.ty + 1 + HAT_ROWS).toBeLessThanOrEqual(CANVAS_ROWS);
      // face: 4 rows starting one row above the eyes
      expect(body.ey - 1).toBeGreaterThanOrEqual(0);
      expect(body.ey - 1 + FACE_ROWS).toBeLessThanOrEqual(BODY_ROWS);
      // neck: 4 rows starting at ny
      expect(body.ny).toBeGreaterThan(body.ey);
      expect(body.ny + NECK_ROWS).toBeLessThanOrEqual(BODY_ROWS);
      // armband: fully inside the body grid
      expect(body.ax).toBeGreaterThanOrEqual(0);
      expect(body.ax + ARMBAND_COLUMNS).toBeLessThanOrEqual(SPRITE_COLUMNS);
      expect(body.ay).toBeGreaterThanOrEqual(0);
      expect(body.ay + ARMBAND_ROWS).toBeLessThanOrEqual(BODY_ROWS);
      // welfare armband: fully inside the body grid too
      expect(body.wx).toBeGreaterThanOrEqual(0);
      expect(body.wx + ARMBAND_COLUMNS).toBeLessThanOrEqual(SPRITE_COLUMNS);
      expect(body.wy).toBeGreaterThanOrEqual(0);
      expect(body.wy + ARMBAND_ROWS).toBeLessThanOrEqual(BODY_ROWS);
    },
  );

  it('draws the welfare badge as the admin badge with green in place of yellow', () => {
    expect(ARMBAND_BADGE_WELFARE).toEqual(ARMBAND_BADGE.map((row) => row.replaceAll('Y', 'G')));
    expect(ARMBAND_BADGE.join('')).not.toContain('G');
  });

  it('draws the asset badge as the admin badge with blue in place of yellow', () => {
    expect(ARMBAND_BADGE_ASSET).toEqual(ARMBAND_BADGE.map((row) => row.replaceAll('Y', 'B')));
    expect(ARMBAND_BADGE.join('')).not.toContain('B');
  });

  it.each(BODIES.map((body, index) => [CHARACTER_PARTS.body[index], body] as const))(
    'places the armband of %s on the body outline, below the eyes',
    (_name, body) => {
      const bandRows = body.rows.slice(body.ay, body.ay + ARMBAND_ROWS);
      const touchesBody = bandRows.some((row) =>
        row.slice(body.ax, body.ax + ARMBAND_COLUMNS).includes('K'),
      );

      expect(touchesBody).toBe(true);
      // 눈은 ey, ey+1 두 행이다.
      expect(body.ay).toBeGreaterThan(body.ey + 1);
    },
  );

  it('gives every body a blink frame that differs from the open-eyed frame', () => {
    for (const body of BODIES) {
      expect(body.blinkRows).not.toEqual(body.rows);
      expect(body.blinkRows).toHaveLength(BODY_ROWS);
    }
  });

  it('builds ink paths for every 8x8 icon', () => {
    expect(ICON_SIZE).toBe(8);
    for (const icon of Object.values(ICONS)) {
      expect(icon.ink).toMatch(/^M\d/);
    }
  });
});

describe('composeCharacter', () => {
  it('composes every body × hat × face × neck combination without throwing', () => {
    const characters = allCharacters();

    expect(characters).toHaveLength(12 * 13 * 9 * 7);
    for (const character of characters) {
      for (const armbands of ARMBAND_COMBINATIONS) {
        const composed = composeCharacter(character, { armbands });
        expect(composed.width).toBe(SPRITE_COLUMNS);
        expect(composed.height).toBe(CANVAS_ROWS);
        expect(composed.layers[0]?.id).toBe('body');
      }
    }
  });

  it('draws only the body for the default character', () => {
    const composed = composeCharacter(DEFAULT_CHARACTER);

    expect(composed.layers.map((layer) => layer.id)).toEqual(['body']);
    expect(composed.layers[0]?.blinkPaths).toBeDefined();
  });

  it('orders layers body → left armband → right armband → neck → face → hat', () => {
    const composed = composeCharacter({ body: 1, hat: 2, face: 1, neck: 1 }, { armbands: BOTH });

    expect(composed.layers.map((layer) => layer.id)).toEqual([
      'body',
      'armband-left',
      'armband-right',
      'neck',
      'face',
      'hat',
    ]);
  });

  it('positions accessories from the body anchors', () => {
    const body = BODIES[1];
    if (!body) throw new Error('missing body');

    const composed = composeCharacter({ body: 1, hat: 1, face: 1, neck: 1 }, { armbands: BOTH });
    const at = (id: string) => composed.layers.find((layer) => layer.id === id);

    expect(at('body')).toMatchObject({ x: 0, y: 6 });
    expect(at('hat')).toMatchObject({ x: 0, y: body.ty + 1 });
    expect(at('face')).toMatchObject({ x: 0, y: 6 + body.ey - 1 });
    expect(at('neck')).toMatchObject({ x: 0, y: 6 + body.ny });
    expect(at('armband-left')).toMatchObject({ x: body.ax, y: 6 + body.ay });
    expect(at('armband-right')).toMatchObject({ x: body.wx, y: 6 + body.wy });
  });

  it('wears a single armband on the left whatever the role, and uses the right only for the second', () => {
    const character = { body: 0, hat: 3, face: 2, neck: 2 };
    const armbandIds = (armbands?: ArmbandFlags) =>
      composeCharacter(character, armbands ? { armbands } : {})
        .layers.map((layer) => layer.id)
        .filter((id) => id.startsWith('armband'));

    expect(armbandIds()).toEqual([]);
    expect(armbandIds(NO_ARMBANDS)).toEqual([]);
    expect(armbandIds(ADMIN_ONLY)).toEqual(['armband-left']);
    expect(armbandIds(WELFARE_ONLY)).toEqual(['armband-left']);
    expect(armbandIds(BOTH)).toEqual(['armband-left', 'armband-right']);
  });

  it('uses the accent colour only in the admin armband (left) and the green only in the welfare armband (right) when both are worn', () => {
    const composed = composeCharacter({ body: 5, hat: 5, face: 2, neck: 2 }, { armbands: BOTH });

    for (const layer of composed.layers) {
      const fills = [...layer.paths, ...(layer.blinkPaths ?? [])].map((path) => path.fill);
      if (layer.id === 'armband-left') {
        expect(fills).toContain(ACCENT);
        expect(fills).not.toContain(WELFARE);
      } else if (layer.id === 'armband-right') {
        expect(fills).toContain(WELFARE);
        expect(fills).not.toContain(ACCENT);
      } else {
        expect(fills.every((fill) => fill === INK || fill === PAPER)).toBe(true);
      }
    }
  });

  it('draws a welfare-only manager in green on the left arm, at the same place as the admin armband', () => {
    for (const [index, body] of BODIES.entries()) {
      const layers = composeCharacter({ body: index, hat: 0, face: 0, neck: 0 }, { armbands: WELFARE_ONLY }).layers;
      const band = layers.find((layer) => layer.id.startsWith('armband'));
      const fills = (band?.paths ?? []).map((path) => path.fill);

      expect(band).toMatchObject({ id: 'armband-left', x: body.ax, y: 6 + body.ay });
      expect(fills).toContain(WELFARE);
      expect(fills).not.toContain(ACCENT);
    }
  });

  it('shows both armbands side by side on every body when one person holds both roles', () => {
    for (const [index] of BODIES.entries()) {
      const layers = composeCharacter({ body: index, hat: 0, face: 0, neck: 0 }, { armbands: BOTH }).layers;
      const admin = layers.find((layer) => layer.id === 'armband-left');
      const welfare = layers.find((layer) => layer.id === 'armband-right');

      expect(admin).toBeDefined();
      expect(welfare).toBeDefined();
      expect((admin?.x ?? 0) + ARMBAND_COLUMNS).toBeLessThanOrEqual(welfare?.x ?? 0);
    }
  });

  it('draws a lone asset manager in blue on the left arm, at the same place as the admin armband', () => {
    for (const [index, body] of BODIES.entries()) {
      const layers = composeCharacter({ body: index, hat: 0, face: 0, neck: 0 }, { armbands: ASSET_ONLY }).layers;
      const bands = layers.filter((layer) => layer.id.startsWith('armband'));

      expect(bands).toHaveLength(1);
      expect(bands[0]).toMatchObject({ id: 'armband-left', x: body.ax, y: 6 + body.ay });
      expect(bands[0]?.paths.map((path) => path.fill)).toEqual([INK, ASSET]);
    }
  });

  it('stacks admin over welfare on the left and wears the asset blue alone on the right when one person holds all three', () => {
    for (const [index, body] of BODIES.entries()) {
      const layers = composeCharacter({ body: index, hat: 0, face: 0, neck: 0 }, { armbands: ALL_THREE }).layers;
      const fillsOf = (id: string) => layers.find((layer) => layer.id === id)?.paths.map((path) => path.fill);

      expect(layers.filter((layer) => layer.id.startsWith('armband')).map((layer) => layer.id)).toEqual(['armband-left', 'armband-right']);
      expect(fillsOf('armband-left')).toEqual([INK, ACCENT, WELFARE]);
      expect(fillsOf('armband-right')).toEqual([INK, ASSET]);
      // 둘을 쌓은 왼쪽은 한 행 위에서 시작하고, 오른쪽은 제자리다.
      expect(layers.find((layer) => layer.id === 'armband-left')).toMatchObject({ x: body.ax, y: 6 + body.ay - 1 });
      expect(layers.find((layer) => layer.id === 'armband-right')).toMatchObject({ x: body.wx, y: 6 + body.wy });
    }
  });

  it('keeps every layer inside the 16×22 canvas', () => {
    for (const character of allCharacters()) {
      for (const layer of composeCharacter(character, { armbands: ALL_THREE }).layers) {
        expect(layer.x).toBeGreaterThanOrEqual(0);
        expect(layer.y).toBeGreaterThanOrEqual(0);
        expect(layer.y).toBeLessThan(CANVAS_ROWS);
      }
    }
  });

  it('does not mutate its input', () => {
    const character = Object.freeze({ body: 2, hat: 4, face: 1, neck: 2 });

    expect(() => composeCharacter(character, { armbands: Object.freeze({ ...BOTH }) })).not.toThrow();
  });

  it.each([
    { body: CHARACTER_PARTS.body.length, hat: 0, face: 0, neck: 0 },
    { body: 0, hat: -1, face: 0, neck: 0 },
    { body: 0, hat: 0, face: CHARACTER_PARTS.face.length, neck: 0 },
    { body: 0, hat: 0, face: 0, neck: 1.5 },
  ])('throws a RangeError for an out-of-range part: %o', (character) => {
    expect(() => composeCharacter(character)).toThrow(RangeError);
  });
});

describe('armbandsFor', () => {
  it('gives no armband without a team', () => {
    expect(armbandsFor(null)).toEqual(NO_ARMBANDS);
    expect(armbandsFor(undefined)).toEqual(NO_ARMBANDS);
  });

  it('maps the team role and the two manager flags independently', () => {
    expect(armbandsFor({ role: 'admin', welfareManager: false, assetManager: false, parkingManager: false, weeklyReportManager: false })).toEqual(ADMIN_ONLY);
    expect(armbandsFor({ role: 'member', welfareManager: true, assetManager: false, parkingManager: false, weeklyReportManager: false })).toEqual(WELFARE_ONLY);
    expect(armbandsFor({ role: 'member', welfareManager: false, assetManager: true, parkingManager: false, weeklyReportManager: false })).toEqual(ASSET_ONLY);
    expect(armbandsFor({ role: 'admin', welfareManager: true, assetManager: false, parkingManager: false, weeklyReportManager: false })).toEqual(BOTH);
    expect(armbandsFor({ role: 'admin', welfareManager: true, assetManager: true, parkingManager: false, weeklyReportManager: false })).toEqual(ALL_THREE);
    expect(armbandsFor({ role: 'member', welfareManager: false, assetManager: false, parkingManager: false, weeklyReportManager: false })).toEqual(NO_ARMBANDS);
  });
});
