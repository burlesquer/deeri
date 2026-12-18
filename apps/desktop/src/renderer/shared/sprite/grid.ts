/**
 * 스프라이트 팔레트. 완장의 다섯 색(팀 관리자의 노랑 Y, 복후비 관리자의 초록 G, 자산 관리자의 파랑 B, 주차 관리자의 보라 P, 주간보고서 관리자의 빨강 R)만 색이고
 * 나머지는 엄격한 1비트다. 값은 tokens.css의 --accent / --welfare / --asset / --parking / --report와 같아야 한다.
 */
export const INK = '#111111';
export const PAPER = '#ffffff';
export const ACCENT = '#ffcc00';
/** 흰 바탕과 검은 윤곽 사이에서 노랑과 헷갈리지 않는 짙은 초록 */
export const WELFARE = '#12a150';
/** 노랑·초록과 헷갈리지 않고 검은 윤곽 안에서도 또렷한 파랑 */
export const ASSET = '#1a5fe0';

/** 노랑·초록·파랑과 헷갈리지 않는 보라 */
export const PARKING = '#9b30e0';

/** 다른 완장 색과 헷갈리지 않는 빨강 */
export const REPORT = '#e5342b';

const PALETTE: Readonly<Record<string, string>> = {
  K: INK,
  W: PAPER,
  Y: ACCENT,
  G: WELFARE,
  B: ASSET,
  P: PARKING,
  R: REPORT,
};
const TRANSPARENT = '.';

export const SPRITE_COLUMNS = 16;
export const BODY_ROWS = 16;
/** 모자가 올라갈 자리: 몸통은 캔버스에서 이만큼 아래에 그려진다. */
export const BODY_OFFSET_Y = 6;
export const CANVAS_ROWS = BODY_OFFSET_Y + BODY_ROWS;

export type Grid = readonly string[];

export interface PathLayer {
  fill: string;
  d: string;
}

/** 격자 크기와 글자를 검증한다. 데이터 오타는 모듈을 불러오는 시점에 바로 드러난다. */
export function validateGrid(name: string, rows: Grid, width: number, height: number): Grid {
  if (rows.length !== height) {
    throw new Error(`${name}: 행 수 ${rows.length} (기대값 ${height})`);
  }
  rows.forEach((row, index) => {
    if (row.length !== width) {
      throw new Error(`${name}: ${index}행 너비 ${row.length} (기대값 ${width})`);
    }
    for (const ch of row) {
      if (ch !== TRANSPARENT && !(ch in PALETTE)) {
        throw new Error(`${name}: ${index}행에 알 수 없는 글자 "${ch}"`);
      }
    }
  });
  return rows;
}

/** 한 행에서 글자 ch가 이어진 구간들을 path 조각으로 만든다. */
export function rowRuns(row: string, y: number, ch: string): string {
  let d = '';
  let x = 0;
  while (x < row.length) {
    if (row[x] !== ch) {
      x += 1;
      continue;
    }
    let length = 1;
    while (row[x + length] === ch) length += 1;
    d += `M${x} ${y}h${length}v1h-${length}z`;
    x += length;
  }
  return d;
}

/** 같은 색이 이어진 가로 구간을 사각형 하나로 묶어 색별 SVG path로 만든다. */
export function gridToPaths(rows: Grid): PathLayer[] {
  return Object.entries(PALETTE).flatMap(([ch, fill]) => {
    const d = rows.map((row, y) => rowRuns(row, y, ch)).join('');
    return d ? [{ fill, d }] : [];
  });
}

/** 일부 행만 바꾼 새 격자(깜빡임 프레임)를 만든다. */
export function overrideRows(rows: Grid, overrides: Readonly<Record<number, string>>): Grid {
  return rows.map((row, index) => overrides[index] ?? row);
}
