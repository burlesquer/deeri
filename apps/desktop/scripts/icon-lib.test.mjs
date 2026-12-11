import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  encodeIco,
  encodePng,
  GHOST_ROWS,
  ICON_SIZES,
  iconLayout,
  PNG_SIGNATURE,
  rasterizeGrid,
  renderIcon,
  TILE,
} from './icon-lib.mjs';

const INK = [0x11, 0x11, 0x11, 0xff];
const PAPER = [0xff, 0xff, 0xff, 0xff];
const CLEAR = [0, 0, 0, 0];

const pixel = (image, x, y) => [...image.data.subarray((y * image.width + x) * 4, (y * image.width + x) * 4 + 4)];

/** PNG를 청크 목록으로 나눈다. */
function chunks(png) {
  const list = [];
  let offset = PNG_SIGNATURE.length;
  while (offset < png.length) {
    const length = png.readUInt32BE(offset);
    list.push({ type: png.toString('ascii', offset + 4, offset + 8), body: png.subarray(offset + 8, offset + 8 + length) });
    offset += 12 + length;
  }
  return list;
}

describe('rasterizeGrid', () => {
  it('maps K, W and anything else to ink, paper and transparent RGBA', () => {
    const image = rasterizeGrid(['K.', 'WK'], 1);

    expect(image).toMatchObject({ width: 2, height: 2 });
    expect([...image.data]).toEqual([...INK, ...CLEAR, ...PAPER, ...INK]);
  });

  it('scales by nearest neighbour so each cell becomes a solid scale×scale block', () => {
    const image = rasterizeGrid(['KW'], 3);

    expect(image).toMatchObject({ width: 6, height: 3 });
    for (let y = 0; y < 3; y += 1) {
      for (let x = 0; x < 6; x += 1) expect(pixel(image, x, y)).toEqual(x < 3 ? INK : PAPER);
    }
  });

  it('rejects ragged grids and non-integer scales', () => {
    expect(() => rasterizeGrid(['KK', 'K'], 1)).toThrow();
    expect(() => rasterizeGrid(['KK'], 1.5)).toThrow();
    expect(() => rasterizeGrid(['KK'], 0)).toThrow();
  });
});

describe('ghost grid', () => {
  it('is 16×16 and uses only K, W and "."', () => {
    expect(GHOST_ROWS).toHaveLength(16);
    for (const row of GHOST_ROWS) expect(row).toMatch(/^[KW.]{16}$/);
  });
});

describe('iconLayout', () => {
  it.each([
    [16, 1, 0],
    [24, 1, 4],
    [32, 2, 0],
    [48, 2, 8],
    [64, 3, 8],
    [128, 6, 16],
    [256, 12, 32],
  ])('uses an integer scale and symmetric padding at %ipx', (size, scale, offset) => {
    expect(iconLayout(size)).toEqual({ scale, offset });
  });

  it('keeps at least two sprite pixels of padding from 40px up', () => {
    for (const size of ICON_SIZES.filter((value) => value >= 40)) {
      const { scale, offset } = iconLayout(size);
      expect(offset / scale).toBeGreaterThanOrEqual(2);
    }
  });

  it('rejects sizes smaller than the sprite', () => {
    expect(() => iconLayout(12)).toThrow();
  });
});

describe('renderIcon', () => {
  it.each(ICON_SIZES)('renders a fully opaque %ipx square using only ink and paper', (size) => {
    const image = renderIcon(size);

    expect(image).toMatchObject({ width: size, height: size });
    expect(image.data).toHaveLength(size * size * 4);
    for (let i = 0; i < image.data.length; i += 4) {
      const rgba = [...image.data.subarray(i, i + 4)];
      expect(rgba[0] === INK[0] || rgba[0] === PAPER[0]).toBe(true);
      expect(rgba).toEqual(rgba[0] === INK[0] ? INK : PAPER);
    }
  });

  it('fills the corners with the tile and centres the ghost', () => {
    const image = renderIcon(64);
    const { scale, offset } = iconLayout(64);

    expect(pixel(image, 0, 0)).toEqual(TILE);
    expect(pixel(image, 63, 63)).toEqual(TILE);
    // 고스트 (7,2)는 흰 몸통, (4,4)는 눈
    expect(pixel(image, offset + 7 * scale, offset + 2 * scale)).toEqual(PAPER);
    expect(pixel(image, offset + 4 * scale, offset + 4 * scale)).toEqual(INK);
  });
});

describe('encodePng', () => {
  it('starts with the PNG signature and an IHDR carrying the dimensions', () => {
    const png = encodePng(renderIcon(48));

    expect(png.subarray(0, 8)).toEqual(PNG_SIGNATURE);
    const [ihdr] = chunks(png);
    expect(ihdr.type).toBe('IHDR');
    expect(ihdr.body.readUInt32BE(0)).toBe(48);
    expect(ihdr.body.readUInt32BE(4)).toBe(48);
    expect([...ihdr.body.subarray(8)]).toEqual([8, 6, 0, 0, 0]);
  });

  it('writes IHDR, IDAT, IEND and pixel data that inflates back to the input', () => {
    const image = renderIcon(24);

    const parts = chunks(encodePng(image));

    expect(parts.map((part) => part.type)).toEqual(['IHDR', 'IDAT', 'IEND']);
    const raw = inflateSync(parts[1].body);
    const stride = image.width * 4;
    expect(raw).toHaveLength((stride + 1) * image.height);
    for (let y = 0; y < image.height; y += 1) {
      const line = raw.subarray(y * (stride + 1), (y + 1) * (stride + 1));
      expect(line[0]).toBe(0);
      expect(line.subarray(1).equals(image.data.subarray(y * stride, (y + 1) * stride))).toBe(true);
    }
  });

  it('rejects a buffer that does not match the dimensions', () => {
    expect(() => encodePng({ width: 2, height: 2, data: Buffer.alloc(3) })).toThrow();
  });
});

describe('encodeIco', () => {
  const images = ICON_SIZES.map((size) => ({ size, png: encodePng(renderIcon(size)) }));

  it('writes an icon header with one directory entry per image', () => {
    const ico = encodeIco(images);

    expect(ico.readUInt16LE(0)).toBe(0);
    expect(ico.readUInt16LE(2)).toBe(1);
    expect(ico.readUInt16LE(4)).toBe(ICON_SIZES.length);
  });

  it('points every entry at an embedded PNG of the stated size', () => {
    const ico = encodeIco(images);

    images.forEach(({ size, png }, index) => {
      const entry = 6 + index * 16;
      expect(ico.readUInt8(entry)).toBe(size === 256 ? 0 : size);
      expect(ico.readUInt8(entry + 1)).toBe(size === 256 ? 0 : size);
      expect(ico.readUInt16LE(entry + 6)).toBe(32);
      const length = ico.readUInt32LE(entry + 8);
      const offset = ico.readUInt32LE(entry + 12);
      expect(length).toBe(png.length);
      expect(ico.subarray(offset, offset + length).equals(png)).toBe(true);
    });
    expect(ico).toHaveLength(6 + 16 * images.length + images.reduce((sum, { png }) => sum + png.length, 0));
  });

  it('rejects an empty list and sizes above 256', () => {
    expect(() => encodeIco([])).toThrow();
    expect(() => encodeIco([{ size: 512, png: Buffer.alloc(1) }])).toThrow();
  });
});

describe('macOS icon', () => {
  it('renders a square PNG large enough for electron-builder to make an .icns from', async () => {
    const { MAC_ICON_SIZE } = await import('./icon-lib.mjs');
    const icon = renderIcon(MAC_ICON_SIZE);

    expect(MAC_ICON_SIZE).toBeGreaterThanOrEqual(512);
    expect(icon.width).toBe(MAC_ICON_SIZE);
    expect(icon.height).toBe(MAC_ICON_SIZE);
    expect(ICON_SIZES).not.toContain(MAC_ICON_SIZE);
  });
});
