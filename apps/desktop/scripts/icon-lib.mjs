// 앱 아이콘 생성기의 순수 함수들. 파일을 쓰는 일은 make-icons.mjs가 한다.
// 네이티브 의존성 없이 node:zlib만으로 PNG와 ICO를 만든다.
import { crc32, deflateSync } from 'node:zlib';

/** 모노 고스트 (승인된 시안의 프레임 A). 16×16, K=잉크, W=종이, .=타일이 비치는 자리 */
export const GHOST_ROWS = [
  '.....KKKKKK.....',
  '...KKWWWWWWKK...',
  '..KWWWWWWWWWWK..',
  '.KWWWWWWWWWWWWK.',
  '.KWWKKWWWWKKWWK.',
  'KWWWKKWWWWKKWWWK',
  'KWWWKKWWWWKKWWWK',
  'KWWWWWWWWWWWWWWK',
  'KWWWWWWKKWWWWWWK',
  'KWWWWWWWWWWWWKWK',
  'KWWWWWWWWWWWKWKK',
  'KWWWWWWWWWWWWKWK',
  'KWWWWWWWWWWWKWKK',
  'KWWWWWWWWWWWWKWK',
  'KWWWKKWWWWKKWWWK',
  '.KKK..KKKK..KKK.',
];

export const ICON_SIZES = [16, 24, 32, 48, 64, 128, 256];
/** macOS 설치본의 앱 아이콘. electron-builder가 이 PNG로 .icns를 만든다(512 이상이어야 한다). .ico에는 넣지 않는다. */
export const MAC_ICON_SIZE = 1024;

const INK = [0x11, 0x11, 0x11, 0xff];
const PAPER = [0xff, 0xff, 0xff, 0xff];
const CLEAR = [0, 0, 0, 0];
/** 타일은 검정: 밝은 작업 표시줄에서는 검은 사각형이, 어두운 작업 표시줄에서는 흰 고스트가 읽힌다. */
export const TILE = INK;
const PALETTE = { K: INK, W: PAPER };

const BYTES_PER_PIXEL = 4;
/** 고스트 양옆에 두고 싶은 여백 (스프라이트 칸 수) */
const PADDING_CELLS = 2;

function assertGrid(rows) {
  const columns = rows[0]?.length ?? 0;
  if (columns === 0 || rows.some((row) => row.length !== columns)) {
    throw new Error('격자의 모든 행은 같은 너비여야 합니다.');
  }
  return columns;
}

function assertScale(scale) {
  if (!Number.isInteger(scale) || scale < 1) throw new Error('배율은 1 이상의 정수여야 합니다.');
}

/**
 * ASCII 격자를 정수 배율(최근접 이웃)로 키운 RGBA 버퍼로 만든다. 팔레트에 없는 글자는 투명.
 * @param {readonly string[]} rows
 * @param {number} scale
 * @returns {{ width: number, height: number, data: Buffer }}
 */
export function rasterizeGrid(rows, scale) {
  const columns = assertGrid(rows);
  assertScale(scale);
  const width = columns * scale;
  const height = rows.length * scale;
  const data = Buffer.alloc(width * height * BYTES_PER_PIXEL);
  for (let y = 0; y < height; y += 1) {
    const row = rows[Math.floor(y / scale)];
    for (let x = 0; x < width; x += 1) {
      const colour = PALETTE[row[Math.floor(x / scale)]] ?? CLEAR;
      data.set(colour, (y * width + x) * BYTES_PER_PIXEL);
    }
  }
  return { width, height, data };
}

/**
 * 아이콘 한 변의 길이에 맞는 고스트 배율과 여백(화면 픽셀).
 * 배율은 항상 정수다. 2칸 여백을 둘 수 있는 크기(40px 이상)에서는 여백을 두고,
 * 그보다 작으면 고스트를 들어가는 한 가장 크게 그린다 (16px, 32px에서는 여백 0).
 * @param {number} size
 * @returns {{ scale: number, offset: number }}
 */
export function iconLayout(size) {
  const columns = GHOST_ROWS[0].length;
  if (!Number.isInteger(size) || size < columns) throw new Error(`아이콘 크기는 ${columns} 이상의 정수여야 합니다.`);
  const padded = Math.floor(size / (columns + PADDING_CELLS * 2));
  const scale = padded >= 2 ? padded : Math.floor(size / columns);
  const offset = (size - columns * scale) / 2;
  if (!Number.isInteger(offset)) throw new Error(`크기 ${size}에서는 고스트를 가운데에 둘 수 없습니다.`);
  return { scale, offset };
}

/**
 * 단색 타일 한가운데에 고스트를 올린 정사각형 아이콘 (불투명 RGBA).
 * @param {number} size
 * @returns {{ width: number, height: number, data: Buffer }}
 */
export function renderIcon(size) {
  const { scale, offset } = iconLayout(size);
  const ghost = rasterizeGrid(GHOST_ROWS, scale);
  const data = Buffer.alloc(size * size * BYTES_PER_PIXEL);
  for (let i = 0; i < size * size; i += 1) data.set(TILE, i * BYTES_PER_PIXEL);
  for (let y = 0; y < ghost.height; y += 1) {
    for (let x = 0; x < ghost.width; x += 1) {
      const source = (y * ghost.width + x) * BYTES_PER_PIXEL;
      if (ghost.data[source + 3] === 0) continue;
      const target = ((y + offset) * size + x + offset) * BYTES_PER_PIXEL;
      ghost.data.copy(data, target, source, source + BYTES_PER_PIXEL);
    }
  }
  return { width: size, height: size, data };
}

export const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PNG_BIT_DEPTH = 8;
const PNG_COLOUR_TYPE_RGBA = 6;

function pngChunk(type, body) {
  const typed = Buffer.concat([Buffer.from(type, 'ascii'), body]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(body.length);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(typed));
  return Buffer.concat([length, typed, checksum]);
}

/**
 * RGBA 버퍼를 PNG(8비트 트루컬러 + 알파, 필터 없음)로 인코딩한다.
 * @param {{ width: number, height: number, data: Buffer }} image
 * @returns {Buffer}
 */
export function encodePng({ width, height, data }) {
  if (data.length !== width * height * BYTES_PER_PIXEL) throw new Error('버퍼 크기가 이미지 크기와 맞지 않습니다.');
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.writeUInt8(PNG_BIT_DEPTH, 8);
  header.writeUInt8(PNG_COLOUR_TYPE_RGBA, 9);
  // 압축 방식, 필터 방식, 인터레이스는 모두 0

  const stride = width * BYTES_PER_PIXEL;
  const scanlines = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    // 각 줄 맨 앞의 0은 "필터 없음"
    data.copy(scanlines, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }

  return Buffer.concat([
    PNG_SIGNATURE,
    pngChunk('IHDR', header),
    pngChunk('IDAT', deflateSync(scanlines, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

const ICO_HEADER_BYTES = 6;
const ICO_ENTRY_BYTES = 16;
const ICO_TYPE_ICON = 1;
const ICO_MAX_DIMENSION = 256;

/**
 * 여러 크기의 PNG를 하나의 .ico로 묶는다 (Windows Vista 이후는 PNG 항목을 그대로 읽는다).
 * @param {readonly { size: number, png: Buffer }[]} images
 * @returns {Buffer}
 */
export function encodeIco(images) {
  if (images.length === 0) throw new Error('아이콘이 하나 이상 필요합니다.');
  const header = Buffer.alloc(ICO_HEADER_BYTES);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(ICO_TYPE_ICON, 2);
  header.writeUInt16LE(images.length, 4);

  let offset = ICO_HEADER_BYTES + ICO_ENTRY_BYTES * images.length;
  const entries = images.map(({ size, png }) => {
    if (size < 1 || size > ICO_MAX_DIMENSION) throw new Error(`ICO에 넣을 수 없는 크기: ${size}`);
    const entry = Buffer.alloc(ICO_ENTRY_BYTES);
    // 너비/높이 1바이트: 256은 0으로 적는다.
    entry.writeUInt8(size % ICO_MAX_DIMENSION, 0);
    entry.writeUInt8(size % ICO_MAX_DIMENSION, 1);
    entry.writeUInt16LE(1, 4); // 색상 평면
    entry.writeUInt16LE(32, 6); // 픽셀당 비트
    entry.writeUInt32LE(png.length, 8);
    entry.writeUInt32LE(offset, 12);
    offset += png.length;
    return entry;
  });

  return Buffer.concat([header, ...entries, ...images.map(({ png }) => png)]);
}

/** 생성되는 파일 이름 */
export const pngFileName = (size) => `icon-${size}.png`;
export const ICO_FILE_NAME = 'icon.ico';
