import { validateGrid, type Grid } from './grid';
import { ARMBAND_COLUMNS, ARMBAND_ROWS } from './parts';

/**
 * 완장 배치. (순수 계산) 역할은 순서가 있는 목록이고, 찬 개수에 따라 자리가 정해진다:
 *   1개 → 왼쪽 / 2개 → 양쪽에 하나씩 / 3개 → 왼쪽 둘, 오른쪽 하나 / 4개 → 양쪽에 둘씩 /
 *   5개 → 왼쪽 셋, 오른쪽 둘 / 6개 → 양쪽에 셋씩. (둘부터는 위아래로 쌓는다)
 * 새 역할은 ARMBAND_KINDS에 이름과 색(팔레트 글자)을 더하면 된다.
 */
export const ARMBAND_KINDS = ['admin', 'welfare', 'asset', 'parking', 'report'] as const;
export type ArmbandKind = (typeof ARMBAND_KINDS)[number];

/** 역할별 완장 색(grid.ts 팔레트의 글자). 팀 관리자는 노랑, 복후비 관리자는 초록, 자산 관리자는 파랑, 주차 관리자는 보라, 주간보고서 관리자는 빨강 */
export const ARMBAND_COLOURS: Readonly<Record<ArmbandKind, string>> = {
  admin: 'Y',
  welfare: 'G',
  asset: 'B',
  parking: 'P',
  report: 'R',
};

/** 한 캐릭터가 찰 수 있는 완장 수. 넘는 것은 그리지 않는다. */
export const MAX_ARMBANDS = 6;
/** 한쪽에 둘이나 셋을 찼을 때의 높이. 셋도 같은 높이에 담는다: 더 높이면 얼굴이 낮은 몸통에서 눈을 가린다. */
export const ARMBAND_STACK_ROWS = 5;

export type ArmbandSide = 'left' | 'right';

/** 어떤 완장을 채울지. 한 사람이 여러 역할일 수 있다. */
export interface ArmbandFlags {
  /** 팀 관리자: 노란 주장 완장 */
  admin: boolean;
  /** 복후비 관리자: 초록 완장 */
  welfare: boolean;
  /** 자산 관리자: 파란 완장 */
  asset: boolean;
  /** 주차 관리자: 보라 완장 */
  parking: boolean;
  /** 주간보고서 관리자: 빨간 완장 */
  report: boolean;
}

export const NO_ARMBANDS: ArmbandFlags = { admin: false, welfare: false, asset: false, parking: false, report: false };

/** 완장을 정하는 데 쓰는 팀에서의 역할 */
export interface ArmbandRoles {
  role: 'admin' | 'member';
  welfareManager: boolean;
  assetManager: boolean;
  parkingManager: boolean;
  weeklyReportManager: boolean;
}

/** 팀에서의 역할로 완장을 정한다. 팀이 없으면 완장도 없다. */
export function armbandsFor(membership: ArmbandRoles | null | undefined): ArmbandFlags {
  if (!membership) return NO_ARMBANDS;
  return {
    admin: membership.role === 'admin',
    welfare: membership.welfareManager,
    asset: membership.assetManager,
    parking: membership.parkingManager,
    report: membership.weeklyReportManager,
  };
}

/** 찬 완장을 정해진 순서(팀 관리자 → 복후비 관리자 → 자산 관리자 → 주차 관리자 → 주간보고서 관리자)의 색 목록으로 */
export const armbandColours = (flags: ArmbandFlags): string[] =>
  ARMBAND_KINDS.filter((kind) => flags[kind]).map((kind) => ARMBAND_COLOURS[kind]);

export interface ArmbandSides {
  left: readonly string[];
  right: readonly string[];
}

/** 순서대로 왼쪽부터 채운다: 반씩 나누고, 홀수면 왼쪽이 하나 더 찬다. */
export function armbandSides(colours: readonly string[]): ArmbandSides {
  const worn = colours.slice(0, MAX_ARMBANDS);
  const leftCount = Math.ceil(worn.length / 2);
  return { left: worn.slice(0, leftCount), right: worn.slice(leftCount) };
}

/** 띠 한 줄: 왼쪽은 `ccKc`, 오른쪽은 좌우를 뒤집은 `cKcc` */
const stripe = (side: ArmbandSide, colour: string): string =>
  side === 'left' ? `${colour}${colour}K${colour}` : `${colour}K${colour}${colour}`;
const BORDER = 'K'.repeat(ARMBAND_COLUMNS);

/**
 * 한쪽에 그릴 격자. 하나면 4행 완장, 둘이면 테두리를 함께 쓰는 5행, 셋이면 사이의 줄을 빼고 색을 맞붙인 5행.
 * 이 크기에서는 글자가 읽히지 않아 검은 줄 하나로 대신한다.
 */
export function armbandGrid(side: ArmbandSide, colours: readonly string[]): Grid | null {
  const [first, second, third] = colours;
  if (first === undefined) return null;
  if (second === undefined) {
    return validateGrid(`armband-${side}`, [BORDER, stripe(side, first), stripe(side, first), BORDER], ARMBAND_COLUMNS, ARMBAND_ROWS);
  }
  const bands =
    third === undefined
      ? [stripe(side, first), BORDER, stripe(side, second)]
      : [stripe(side, first), stripe(side, second), stripe(side, third)];
  return validateGrid(`armband-${side}-stack`, [BORDER, ...bands, BORDER], ARMBAND_COLUMNS, ARMBAND_STACK_ROWS);
}

/** 몸통마다 정해 둔 완장 자리(몸통 격자 기준). 왼쪽 (ax, ay), 오른쪽 (wx, wy) */
export interface ArmbandAnchors {
  ax: number;
  ay: number;
  wx: number;
  wy: number;
}

export interface PlacedArmband {
  side: ArmbandSide;
  /** 몸통 격자 안에서의 왼쪽 위 칸 */
  x: number;
  y: number;
  rows: Grid;
}

/** 색 목록(순서대로)을 몸통 위의 격자로 놓는다. 둘이나 셋을 쌓은 쪽은 한 행 위에서 시작한다. */
export function layoutArmbands(colours: readonly string[], anchors: ArmbandAnchors): PlacedArmband[] {
  const sides = armbandSides(colours);
  const place = (side: ArmbandSide, x: number, y: number): PlacedArmband[] => {
    const rows = armbandGrid(side, sides[side]);
    if (!rows) return [];
    return [{ side, x, y: rows.length === ARMBAND_STACK_ROWS ? y - 1 : y, rows }];
  };
  return [...place('left', anchors.ax, anchors.ay), ...place('right', anchors.wx, anchors.wy)];
}
