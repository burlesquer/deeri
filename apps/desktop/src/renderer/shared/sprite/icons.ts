import { rowRuns, type Grid } from './grid';

export const ICON_SIZE = 8;

/** 8×8 아이콘. '#'은 잉크(글자색), 'o'는 채움(칩 배경색), '.'은 투명. */
const SOURCES = {
  coin: ['..####..', '.#oooo#.', '#oo#ooo#', '#oo#ooo#', '#oo#ooo#', '#oo#ooo#', '.#oooo#.', '..####..'],
  list: ['########', '#oooooo#', '#o#o##o#', '#oooooo#', '#o#o##o#', '#oooooo#', '#o#o##o#', '########'],
  cal: ['.#....#.', '########', '########', '#oooooo#', '#o#o#oo#', '#oooooo#', '#o#o##o#', '########'],
  clock: ['..####..', '.#oooo#.', '#oo#ooo#', '#oo#ooo#', '#oo##oo#', '#oooooo#', '.#oooo#.', '..####..'],
  box: ['..####..', '.#oooo#.', '########', '#oo##oo#', '#oo##oo#', '#oooooo#', '#oooooo#', '########'],
  key: ['..####..', '.#oooo#.', '.#o##o#.', '.#oooo#.', '..####..', '...##...', '...###..', '...###..'],
  plus: ['########', '#oooooo#', '#oo##oo#', '#o####o#', '#o####o#', '#oo##oo#', '#oooooo#', '########'],
  flag: ['.#......', '.######.', '.#oooo#.', '.#oooo#.', '.######.', '.#......', '.#......', '###.....'],
  face: ['..####..', '.#oooo#.', '#o#oo#o#', '#o#oo#o#', '#oooooo#', '#oooooo#', '#o#oo#o#', '.#.##.#.'],
  exit: ['#####...', '#ooo#...', '#ooo#.#.', '#oo#####', '#oo#####', '#ooo#.#.', '#ooo#...', '#####...'],
  check: ['........', '.......#', '......##', '#....##.', '##..##..', '.####...', '..##....', '........'],
  sleep: ['..###...', '.#oo#...', '#oo#....', '#oo#....', '#oo#....', '#ooo#..#', '.#ooo##.', '..####..'],
  person: ['..####..', '.#oooo#.', '.#oooo#.', '..####..', '.######.', '#oooooo#', '#oooooo#', '########'],
  prev: ['.....#..', '....##..', '...###..', '..####..', '..####..', '...###..', '....##..', '.....#..'],
  next: ['..#.....', '..##....', '..###...', '..####..', '..####..', '..###...', '..##....', '..#.....'],
  bell: ['...##...', '..#oo#..', '.#oooo#.', '.#oooo#.', '.#oooo#.', '########', '...##...', '........'],
  mail: ['........', '########', '##oooo##', '#o#oo#o#', '#oo##oo#', '#oooooo#', '########', '........'],
  down: ['...##...', '...##...', '...##...', '.######.', '..####..', '...##...', '........', '########'],
  gear: ['.#.##.#.', '########', '.##oo##.', '##oooo##', '##oooo##', '.##oo##.', '########', '.#.##.#.'],
  pencil: ['.....##.', '....#oo#', '...#oo#.', '..#oo#..', '.#oo#...', '#oo#....', '#o#.....', '###.....'],
  arrowUp: ['........', '...##...', '..####..', '.######.', '########', '........', '........', '........'],
  arrowDown: ['........', '........', '........', '########', '.######.', '..####..', '...##...', '........'],
  parking: ['########', '#oooooo#', '#o###oo#', '#o#oo#o#', '#o###oo#', '#o#oooo#', '#o#oooo#', '########'],
  report: ['######..', '#ooooo#.', '#oooooo#', '#o####o#', '#oooooo#', '#o####o#', '#oooooo#', '########'],
  shield: ['########', '#oooooo#', '#oo##oo#', '#oo##oo#', '#oooooo#', '.#oooo#.', '..#oo#..', '...##...'],
  close: ['........', '.##..##.', '..####..', '...##...', '..####..', '.##..##.', '........', '........'],
} as const satisfies Record<string, Grid>;

export type IconName = keyof typeof SOURCES;

function validateIcon(name: string, rows: Grid): Grid {
  if (rows.length !== ICON_SIZE || rows.some((row) => row.length !== ICON_SIZE || /[^#o.]/.test(row))) {
    throw new Error(`icon "${name}": ${ICON_SIZE}×${ICON_SIZE} 격자가 아닙니다.`);
  }
  return rows;
}

const runs = (rows: Grid, ch: string): string => rows.map((row, y) => rowRuns(row, y, ch)).join('');

export interface IconPaths {
  ink: string;
  fill: string;
}

export const ICONS: Readonly<Record<IconName, IconPaths>> = Object.fromEntries(
  Object.entries(SOURCES).map(([name, rows]) => {
    const valid = validateIcon(name, rows);
    return [name, { ink: runs(valid, '#'), fill: runs(valid, 'o') }];
  }),
) as Record<IconName, IconPaths>;
