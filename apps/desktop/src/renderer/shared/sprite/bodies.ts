import { BODY_ROWS, overrideRows, SPRITE_COLUMNS, validateGrid, type Grid } from './grid';
import { ARMBAND_COLUMNS } from './parts';

export interface BodyDef {
  /** 머리 꼭대기 행 (모자가 앉는 자리) */
  ty: number;
  /** 눈의 첫 행 */
  ey: number;
  /** 목 장식이 시작되는 행 */
  ny: number;
  /** 왼쪽 완장의 왼쪽 위 칸. 몸통 왼쪽 윤곽에 걸치고 눈·입을 가리지 않는 자리. 둘을 쌓으면 한 행 위에서 시작한다. */
  ax: number;
  ay: number;
  /** 오른쪽 완장의 왼쪽 위 칸: 왼쪽 완장을 좌우로 뒤집은 자리(반대쪽 팔) */
  wx: number;
  wy: number;
  rows: Grid;
  /** 눈을 감은 프레임 */
  blinkRows: Grid;
}

interface BodySource extends Omit<BodyDef, 'blinkRows' | 'wx' | 'wy'> {
  blink: Readonly<Record<number, string>>;
}

/** 순서는 @deeri/shared의 CHARACTER_PARTS.body와 같아야 한다. */
const SOURCES: readonly BodySource[] = [
  {
    // 고스트
    ty: 0, ey: 5, ny: 10, ax: 0, ay: 10,
    rows: [
      '.....KKKKKK.....', '...KKWWWWWWKK...', '..KWWWWWWWWWWK..', '.KWWWWWWWWWWWWK.',
      '.KWWKKWWWWKKWWK.', 'KWWWKKWWWWKKWWWK', 'KWWWKKWWWWKKWWWK', 'KWWWWWWWWWWWWWWK',
      'KWWWWWWKKWWWWWWK', 'KWWWWWWWWWWWWKWK', 'KWWWWWWWWWWWKWKK', 'KWWWWWWWWWWWWKWK',
      'KWWWWWWWWWWWKWKK', 'KWWWWWWWWWWWWKWK', 'KWWWKKWWWWKKWWWK', '.KKK..KKKK..KKK.',
    ],
    blink: { 4: '.KWWWWWWWWWWWWK.', 5: 'KWWWKKWWWWKKWWWK', 6: 'KWWWWWWWWWWWWWWK' },
  },
  {
    // 냥이
    ty: 3, ey: 5, ny: 11, ax: 2, ay: 10,
    rows: [
      '..K..........K..', '.KWK........KWK.', '.KWWK......KWWK.', '.KWWWKKKKKKWWWK.',
      '.KWWWWWWWWWWWWK.', '.KWWKKWWWWKKWWK.', '.KWWKKWWWWKKWWK.', '.KWWWWWKKWWWWWK.',
      '.KWWWWKWWKWWWWK.', '..KWWWWWWWWWWK..', '...KKWWWWWWKK...', '..KWWWWWWWWWWK..',
      '..KWWWWWWWWWWK..', '..KWWWWWWWWWWK..', '..KWWKWWWWKWWK..', '..KKKKKKKKKKKK..',
    ],
    blink: { 5: '.KWWWWWWWWWWWWK.' },
  },
  {
    // 깡통봇
    ty: 2, ey: 4, ny: 11, ax: 3, ay: 11,
    rows: [
      '.......KK.......', '.......KK.......', '..KKKKKKKKKKKK..', '..KWWWWWWWWWWK..',
      '..KWKKKWWKKKWK..', 'KKKWKKKWWKKKWKKK', 'KKKWWWWWWWWWWKKK', '..KWWKWKKWKWWK..',
      '..KWWWWWWWWWWK..', '..KKKKKKKKKKKK..', '....KWWWWWWK....', '...KKWWWWWWKK...',
      '...KWWWWWWWWK...', '...KWWWWWWWWK...', '...KWWKKKKWWK...', '...KKKK..KKKK...',
    ],
    blink: { 4: '..KWWWWWWWWWWK..' },
  },
  {
    // 버섯
    ty: 0, ey: 9, ny: 12, ax: 2, ay: 12,
    rows: [
      '.....KKKKKK.....', '...KKWWWWWWKK...', '..KWWWKKWWWWWK..', '.KWWWWKKWWWKKWK.',
      '.KWKKWWWWWWKKWK.', 'KWWKKWWWWWWWWWWK', 'KWWWWWWWWWWWWWWK', 'KKKKKKKKKKKKKKKK',
      '..KWWWWWWWWWWK..', '..KWKKWWWWKKWK..', '..KWKKWWWWKKWK..', '..KWWWWKKWWWWK..',
      '..KWWWWWWWWWWK..', '...KWWWWWWWWK...', '...KWWWWWWWWK...', '....KKKKKKKK....',
    ],
    blink: { 9: '..KWWWWWWWWWWK..' },
  },
  {
    // 삐약이
    ty: 2, ey: 5, ny: 10, ax: 0, ay: 8,
    rows: [
      '......KK........', '.....KWWK.......', '....KKKKKKKK....', '..KKWWWWWWWWKK..',
      '.KWWWWWWWWWWWWK.', '.KWWKKWWWWKKWWK.', '.KWWKKWWWWKKWWK.', 'KWWWWWKKKKWWWWWK',
      'KWWWWWWKKWWWWWWK', 'KWWWWWWWWWWWWWWK', 'KWKWWWWWWWWWWKWK', 'KWKKWWWWWWWWKKWK',
      '.KWWWWWWWWWWWWK.', '..KKWWWWWWWWKK..', '....KKKKKKKK....', '....KK....KK....',
    ],
    blink: { 5: '.KWWWWWWWWWWWWK.' },
  },
  {
    // 문어
    ty: 0, ey: 4, ny: 9, ax: 0, ay: 10,
    rows: [
      '....KKKKKKKK....', '..KKWWWWWWWWKK..', '.KWWWWWWWWWWWWK.', 'KWWWWWWWWWWWWWWK',
      'KWWWKKWWWWKKWWWK', 'KWWWKKWWWWKKWWWK', 'KWWWWWWWWWWWWWWK', 'KWWWWWKWWKWWWWWK',
      'KWWWWWWKKWWWWWWK', '.KWWWWWWWWWWWWK.', 'KWWKWWKWWKWWKWWK', 'KWWKWWKWWKWWKWWK',
      'KWWKWWKWWKWWKWWK', 'KWWKWWKWWKWWKWWK', '.KK.KK.KK.KK.KK.', '................',
    ],
    blink: { 4: 'KWWWWWWWWWWWWWWK' },
  },
  {
    // 사슴
    ty: 3, ey: 5, ny: 11, ax: 2, ay: 11,
    rows: [
      '.K.K........K.K.', '.KKK........KKK.', '..K..........K..', '..KKKKKKKKKKKK..',
      'KKWWWWWWWWWWWWKK', '.KWWKKWWWWKKWWK.', '.KWWKKWWWWKKWWK.', '.KWWWWWWWWWWWWK.',
      '.KWWWWWKKWWWWWK.', '..KWWWWWWWWWWK..', '...KKWWWWWWKK...', '..KWWWWWWWWWWK..',
      '..KWWWKWWWWWWK..', '..KWWWWWWKWWWK..', '..KWWKWWWWKWWK..', '..KKKKKKKKKKKK..',
    ],
    blink: { 5: '.KWWWWWWWWWWWWK.' },
  },
  {
    // 곰
    ty: 3, ey: 5, ny: 11, ax: 0, ay: 11,
    rows: [
      '................', '..KK........KK..', '.KWWK......KWWK.', '.KWWKKKKKKKKWWK.',
      '.KWWWWWWWWWWWWK.', '.KWWKKWWWWKKWWK.', '.KWWKKWWWWKKWWK.', '.KWWWWKKKKWWWWK.',
      '.KWWWWWKKWWWWWK.', '..KWWWWWWWWWWK..', '..KKWWWWWWWWKK..', '.KWWWWWWWWWWWWK.',
      'KWWWWWWWWWWWWWWK', 'KWWWWWWWWWWWWWWK', '.KWWWKWWWWKWWWK.', '.KKKKKKKKKKKKKK.',
    ],
    blink: { 5: '.KWWWWWWWWWWWWK.' },
  },
  {
    // 토끼
    ty: 4, ey: 6, ny: 11, ax: 2, ay: 11,
    rows: [
      '...KK......KK...', '..KWWK....KWWK..', '..KWWK....KWWK..', '..KWWK....KWWK..',
      '..KWWKKKKKKWWK..', '.KWWWWWWWWWWWWK.', '.KWWKKWWWWKKWWK.', '.KWWKKWWWWKKWWK.',
      '.KWWWWWKKWWWWWK.', '.KWWWWKWWKWWWWK.', '..KKWWWWWWWWKK..', '..KWWWWWWWWWWK..',
      '..KWWWWWWWWWWK..', '..KWWWWWWWWWWK..', '..KWWKWWWWKWWK..', '..KKKKKKKKKKKK..',
    ],
    blink: { 6: '.KWWWWWWWWWWWWK.' },
  },
  {
    // 펭귄
    ty: 1, ey: 5, ny: 9, ax: 0, ay: 9,
    rows: [
      '................', '....KKKKKKKK....', '..KKKKKKKKKKKK..', '.KKKKKKKKKKKKKK.',
      '.KWWWWWKKWWWWWK.', '.KWWKKWWWWKKWWK.', '.KWWKKWWWWKKWWK.', '.KKWWWWKKWWWWKK.',
      'KKKWWWWWWWWWWKKK', 'KKKWWWWWWWWWWKKK', 'KKKWWWWWWWWWWKKK', 'K.KWWWWWWWWWWK.K',
      '..KWWWWWWWWWWK..', '..KKWWWWWWWWKK..', '...KKKKKKKKKK...', '..KKKK....KKKK..',
    ],
    blink: { 5: '.KWWWWWWWWWWWWK.' },
  },
  {
    // 개구리
    ty: 2, ey: 3, ny: 10, ax: 0, ay: 11,
    rows: [
      '................', '...KKKK..KKKK...', '..KWWWWKKWWWWK..', '..KWKKWWWWKKWK..',
      '..KWKKWWWWKKWK..', '.KWWWWWWWWWWWWK.', 'KWWWWWWWWWWWWWWK', 'KWWKWWWWWWWWKWWK',
      'KWWWKKKKKKKKWWWK', '.KWWWWWWWWWWWWK.', '..KKWWWWWWWWKK..', '.KWWWWWWWWWWWWK.',
      'KWWKWWWWWWWWKWWK', 'KWWKWWWWWWWWKWWK', 'KWWKKWWWWWWKKWWK', '.KK..KKKKKK..KK.',
    ],
    blink: { 3: '..KWWWWWWWWWWK..' },
  },
  {
    // 강아지
    ty: 2, ey: 5, ny: 11, ax: 2, ay: 11,
    rows: [
      '................', '.KKK........KKK.', 'KKKKKKKKKKKKKKKK', 'KKKKWWWWWWWWKKKK',
      '.KKWWWWWWWWWWKK.', '.KWWKKWWWWKKWWK.', '.KWWKKWWWWKKWWK.', '.KWWWWKKKKWWWWK.',
      '.KWWWWWKKWWWWWK.', '..KWWWWKKWWWWK..', '...KKWWWWWWKK...', '..KWWWWWWWWWWK..',
      '..KWWWWWWWWWWK.K', '..KWWWWWWWWWWKK.', '..KWWKWWWWKWWK..', '..KKKKKKKKKKKK..',
    ],
    blink: { 5: '.KWWWWWWWWWWWWK.' },
  },
];

export const BODIES: readonly BodyDef[] = SOURCES.map(({ blink, ...body }, index) => ({
  ...body,
  wx: SPRITE_COLUMNS - ARMBAND_COLUMNS - body.ax,
  wy: body.ay,
  rows: validateGrid(`body[${index}]`, body.rows, SPRITE_COLUMNS, BODY_ROWS),
  blinkRows: validateGrid(
    `body[${index}].blink`,
    overrideRows(body.rows, blink),
    SPRITE_COLUMNS,
    BODY_ROWS,
  ),
}));
