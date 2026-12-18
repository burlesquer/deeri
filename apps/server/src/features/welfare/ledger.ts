import ExcelJS from 'exceljs';
import { formatCardNumber } from '@deeri/shared';
import { addSheetWithView } from '../../lib/xlsx.js';
import { monthNumberOf, yearOf } from './dates.js';

/** 장부 한 줄: 인증된 팀원 한 명 */
export interface LedgerRow {
  /** 이름(실명). 없으면 닉네임 */
  name: string;
  /** 카드번호 전체(숫자 16자리). 전체 번호를 받기 전에 인증한 계정은 null */
  cardNumber: string | null;
  cardSuffix: string;
  /** 한도금액 (그 달 크레딧) */
  credit: number;
  prevBalance: number;
  used: number;
}

export interface LedgerInput {
  month: string;
  department: string;
  teamName: string;
  /** 복후비 관리자의 이름(실명). 없으면 닉네임 */
  managerName: string;
  rows: readonly LedgerRow[];
}

const TITLE = '부서별 복리후생비 관리대장';
const SUBTITLE = '** 복리후생비 내역관리(내부 복리후생비 관리용)';
const HEADERS = ['카드번호', '부서명', '팀명', '이름', '한도금액', '전월잔액', '사용가능금액', '사용금액', '누적잔액', '비고'];
const TITLE_ROW = 2;
const SUBTITLE_ROW = 3;
const MANAGER_ROW = 5;
const HEADER_ROW = 7;
const FIRST_DATA_ROW = HEADER_ROW + 1;
/** B(월) ~ L(비고) */
const FIRST_COLUMN = 2;
const LAST_COLUMN = 12;
const SUM_COLUMNS = ['G', 'H', 'I', 'J', 'K'] as const;

// 색과 글꼴은 예전 장부(복리후생비.xlsx)를 따른다. 행 높이는 예전 값(13pt)으로는 10pt 맑은 고딕의
// 위아래가 잘려서 넉넉하게 잡았고, 열 너비는 기본값에 기대지 않고 열마다 정한다.
const FONT_NAME = '맑은 고딕';
const FONT_SIZE = 10;
const TITLE_FONT_SIZE = 15;
const BLACK = 'FF000000';
const WHITE = 'FFFFFFFF';
const HEADER_FILL = 'FFD0CECE';
const MANAGER_FILL = 'FF404040';
const NUMBER_FORMAT = '#,##0';
const ROW_HEIGHT = 18;
const TITLE_ROW_HEIGHT = 26;
/** 열 너비(글자 수). 글자 열(D·E·F)은 최소값이고, 내용이 길면 그만큼 넓힌다. */
const COLUMN_WIDTHS: Record<string, number> = {
  A: 3,
  B: 10,
  C: 22,
  D: 16,
  E: 16,
  F: 12,
  G: 13,
  H: 13,
  I: 15,
  J: 13,
  K: 13,
  L: 20,
};
const TEXT_PADDING = 3;
const ILLEGAL_FILE_NAME_CHARS = /[<>:"/\\|?*\u0000-\u001f]/g;

const thin: Partial<ExcelJS.Border> = { style: 'thin', color: { argb: BLACK } };
const double: Partial<ExcelJS.Border> = { style: 'double', color: { argb: BLACK } };
const font = (overrides: Partial<ExcelJS.Font> = {}): Partial<ExcelJS.Font> => ({
  name: FONT_NAME,
  size: FONT_SIZE,
  color: { argb: BLACK },
  ...overrides,
});
const solid = (argb: string): ExcelJS.Fill => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });

/** 전체 번호를 모르는 계정(예전에 인증)은 끝 4자리만 찍는다. */
export function maskedCard(cardSuffix: string): string {
  return `****-****-****-${cardSuffix}`;
}

/** 장부의 카드번호 칸: 1234-5678-9012-3456. 숫자가 아니라 글자로 넣는다. */
export function ledgerCard(row: Pick<LedgerRow, 'cardNumber' | 'cardSuffix'>): string {
  return row.cardNumber === null ? maskedCard(row.cardSuffix) : formatCardNumber(row.cardNumber);
}

/** 엑셀 열 너비 단위로 본 글자 폭. 한글·한자 같은 전각 글자는 두 칸을 차지한다. */
export function displayWidth(value: string): number {
  return [...value].reduce((width, char) => width + ((char.codePointAt(0) ?? 0) > 0x2e7f ? 2 : 1), 0);
}

export function ledgerSheetName(month: string): string {
  return `${yearOf(month)}년 ${monthNumberOf(month)}월`;
}

/** Windows 파일 이름에 못 쓰는 글자는 _ 로 바꾸고, 끝의 점과 공백은 뗀다. */
export const safeFileSegment = (value: string): string =>
  value.replace(ILLEGAL_FILE_NAME_CHARS, '_').replace(/[. ]+$/, '').trim();

/** `{연도}년_{월}월_{부서명}_{팀명}_복리후생비.xlsx`. 월은 0을 채우지 않고, 부서명이 비면 그 마디를 뺀다. */
export function ledgerFileName(month: string, department: string, teamName: string): string {
  const safeDepartment = safeFileSegment(department);
  const safeTeam = safeFileSegment(teamName) || '팀';
  const segments = [
    `${yearOf(month)}년`,
    `${monthNumberOf(month)}월`,
    ...(safeDepartment === '' ? [] : [safeDepartment]),
    safeTeam,
    '복리후생비.xlsx',
  ];
  return segments.join('_');
}

/** 머리글과 월 칸(B열)이 쓰는 모양: 굵게, 회색 바탕, 아래 겹줄 */
function styleHeaderCell(cell: ExcelJS.Cell, isFirst: boolean): void {
  cell.font = font({ bold: true });
  cell.fill = solid(HEADER_FILL);
  cell.alignment = { horizontal: 'center', vertical: 'middle' };
  cell.border = { top: thin, bottom: double, right: thin, ...(isFirst ? { left: thin } : {}) };
}

function styleBodyCell(cell: ExcelJS.Cell, column: string): void {
  cell.font = font();
  cell.border = { bottom: thin, right: thin };
  cell.alignment = {
    horizontal: column === 'G' ? 'right' : column === 'L' ? 'left' : 'center',
    vertical: 'middle',
  };
  if (column >= 'G' && column <= 'K') cell.numFmt = NUMBER_FORMAT;
}

function writeHeader(sheet: ExcelJS.Worksheet, input: LedgerInput, monthLabel: string): void {
  sheet.mergeCells(`B${TITLE_ROW}:D${TITLE_ROW}`);
  const title = sheet.getCell(`B${TITLE_ROW}`);
  title.value = TITLE;
  title.font = font({ bold: true, size: TITLE_FONT_SIZE });
  title.alignment = { vertical: 'middle' };
  sheet.getRow(TITLE_ROW).height = TITLE_ROW_HEIGHT;

  sheet.mergeCells(`B${SUBTITLE_ROW}:E${SUBTITLE_ROW}`);
  const subtitle = sheet.getCell(`B${SUBTITLE_ROW}`);
  subtitle.value = SUBTITLE;
  subtitle.font = font({ bold: true });
  subtitle.alignment = { vertical: 'middle' };
  sheet.getRow(SUBTITLE_ROW).height = ROW_HEIGHT;

  const managerCells: [string, string][] = [
    [`B${MANAGER_ROW}`, '담당자'],
    [`C${MANAGER_ROW}`, input.managerName],
  ];
  for (const [address, value] of managerCells) {
    const cell = sheet.getCell(address);
    cell.value = value;
    cell.font = font({ bold: true, color: { argb: WHITE } });
    cell.fill = solid(MANAGER_FILL);
    cell.alignment = { vertical: 'middle' };
  }
  sheet.getRow(MANAGER_ROW).height = ROW_HEIGHT;

  const header = sheet.getRow(HEADER_ROW);
  header.height = ROW_HEIGHT;
  [monthLabel, ...HEADERS].forEach((label, index) => {
    const cell = header.getCell(FIRST_COLUMN + index);
    cell.value = label;
    styleHeaderCell(cell, index === 0);
  });
}

function writeDataRow(
  sheet: ExcelJS.Worksheet,
  rowNumber: number,
  monthLabel: string,
  input: Pick<LedgerInput, 'department' | 'teamName'>,
  row: LedgerRow,
): void {
  const available = row.credit + row.prevBalance;
  const values: Record<string, ExcelJS.CellValue> = {
    C: ledgerCard(row),
    D: input.department,
    E: input.teamName,
    F: row.name,
    G: row.credit,
    // 예전 장부는 앞 달 시트를 가리키는 수식이었다. 시트가 하나뿐이라 값으로 적는다.
    H: row.prevBalance,
    I: { formula: `G${rowNumber}+H${rowNumber}`, result: available },
    J: row.used,
    K: { formula: `I${rowNumber}-J${rowNumber}`, result: available - row.used },
    L: null,
  };
  const sheetRow = sheet.getRow(rowNumber);
  sheetRow.height = ROW_HEIGHT;
  const monthCell = sheetRow.getCell('B');
  monthCell.value = monthLabel;
  styleHeaderCell(monthCell, true);
  for (const [column, value] of Object.entries(values)) {
    const cell = sheetRow.getCell(column);
    cell.value = value;
    styleBodyCell(cell, column);
  }
}

function writeTotalRow(sheet: ExcelJS.Worksheet, rowNumber: number, rows: readonly LedgerRow[]): void {
  const sum = (pick: (row: LedgerRow) => number): number =>
    rows.reduce((total, row) => total + pick(row), 0);
  const totals: Record<(typeof SUM_COLUMNS)[number], number> = {
    G: sum((row) => row.credit),
    H: sum((row) => row.prevBalance),
    I: sum((row) => row.credit + row.prevBalance),
    J: sum((row) => row.used),
    K: sum((row) => row.credit + row.prevBalance - row.used),
  };
  const lastDataRow = rowNumber - 1;
  const sheetRow = sheet.getRow(rowNumber);
  sheetRow.height = ROW_HEIGHT;
  for (let column = FIRST_COLUMN; column <= LAST_COLUMN; column += 1) {
    const cell = sheetRow.getCell(column);
    const letter = cell.address.replace(/\d+/g, '');
    styleBodyCell(cell, letter);
    cell.font = font({ bold: true });
    cell.fill = solid(HEADER_FILL);
    if (column === FIRST_COLUMN) cell.border = { ...cell.border, left: thin };
  }
  sheetRow.getCell('B').value = '합계';
  sheetRow.getCell('B').alignment = { horizontal: 'center', vertical: 'middle' };
  for (const column of SUM_COLUMNS) {
    // 팀원이 없으면 합칠 범위가 없다. 0으로 적는다.
    sheetRow.getCell(column).value =
      rows.length === 0
        ? 0
        : {
            formula: `SUM(${column}${FIRST_DATA_ROW}:${column}${lastDataRow})`,
            result: totals[column],
          };
  }
}

/** 월별 장부 엑셀. 시트는 `{YYYY}년 {M}월` 하나뿐이다. */
export async function buildLedger(input: LedgerInput): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = addSheetWithView(workbook, ledgerSheetName(input.month));
  sheet.properties.defaultRowHeight = ROW_HEIGHT;
  // 부서명·팀명·이름은 길 수 있다. 가장 긴 내용이 잘리지 않게 넓힌다.
  const longest: Record<string, string[]> = {
    D: [input.department],
    E: [input.teamName],
    F: input.rows.map((row) => row.name),
  };
  for (const [column, minimum] of Object.entries(COLUMN_WIDTHS)) {
    const needed = (longest[column] ?? []).map((value) => displayWidth(value) + TEXT_PADDING);
    sheet.getColumn(column).width = Math.max(minimum, ...needed);
  }

  const monthLabel = `${monthNumberOf(input.month)}월`;
  writeHeader(sheet, input, monthLabel);
  input.rows.forEach((row, index) =>
    writeDataRow(sheet, FIRST_DATA_ROW + index, monthLabel, input, row),
  );
  writeTotalRow(sheet, FIRST_DATA_ROW + input.rows.length, input.rows);

  return Buffer.from(await workbook.xlsx.writeBuffer());
}
