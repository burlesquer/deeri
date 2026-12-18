import type ExcelJS from 'exceljs';
import { dayOf, dotted, monthNumberOf } from '../welfare/dates.js';
import { nextWeekOf, weekEndOf } from './week.js';

/** 주간보고서 엑셀 두 가지가 함께 쓰는 셀·날짜 도우미 */

const FONT_NAME = '맑은 고딕';
const BLACK = 'FF000000';
/** 엑셀이 허용하는 줄 높이의 한계(pt). 이보다 긴 글은 여러 줄을 합친 칸에 넣는다. */
const ROW_HEIGHT_MAX = 409;
/** 글자 크기에 대한 한 줄의 높이 */
const LINE_HEIGHT_RATIO = 1.65;
const CELL_PADDING = 8;
/** 엑셀의 열 너비는 11pt 숫자 하나를 1로 센다. */
const BASE_FONT_SIZE = 11;

export const font = (overrides: Partial<ExcelJS.Font> = {}): Partial<ExcelJS.Font> => ({
  name: FONT_NAME,
  size: BASE_FONT_SIZE,
  color: { argb: BLACK },
  ...overrides,
});

export const boxOf = (style: ExcelJS.BorderStyle): Partial<ExcelJS.Borders> => {
  const line: Partial<ExcelJS.Border> = { style, color: { argb: BLACK } };
  return { top: line, bottom: line, left: line, right: line };
};

export const fillOf = (argb: string): ExcelJS.Fill => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });

export const CENTER: Partial<ExcelJS.Alignment> = { horizontal: 'center', vertical: 'middle', wrapText: true };
export const LEFT: Partial<ExcelJS.Alignment> = { horizontal: 'left', vertical: 'middle', wrapText: true };

export interface CellStyle {
  font: Partial<ExcelJS.Font>;
  alignment: Partial<ExcelJS.Alignment>;
  border: Partial<ExcelJS.Borders>;
  fill?: ExcelJS.Fill;
}

/** 한글 같은 넓은 글자는 두 칸을 차지한다. */
const columnsOf = (line: string): number => [...line].reduce((sum, char) => sum + ((char.codePointAt(0) ?? 0) > 0x2e7f ? 2 : 1), 0);

/** 그 너비의 칸에서 접힌 줄까지 센 줄 수 (어림) */
function wrappedLines(text: string, width: number, fontSize: number): number {
  const perLine = Math.max(1, Math.floor((width * BASE_FONT_SIZE) / fontSize) - 1);
  return text.split('\n').reduce((sum, line) => sum + Math.max(1, Math.ceil(columnsOf(line) / perLine)), 0);
}

export interface BlockCell {
  text: string;
  style: CellStyle;
}

/**
 * 글이 모두 보이는 높이로 한 줄을 쓴다. 한계보다 높아야 하면 여러 줄을 합쳐 쓴다.
 * 돌려주는 값은 다음 줄의 번호다.
 */
export function writeBlock(sheet: ExcelJS.Worksheet, rowNumber: number, cells: readonly BlockCell[]): number {
  const height = Math.max(
    ...cells.map(({ text, style }, index) => {
      const size = style.font.size ?? BASE_FONT_SIZE;
      return wrappedLines(text, sheet.getColumn(index + 1).width ?? 1, size) * size * LINE_HEIGHT_RATIO + CELL_PADDING;
    }),
  );
  const span = Math.ceil(height / ROW_HEIGHT_MAX);
  for (let offset = 0; offset < span; offset += 1) {
    const row = sheet.getRow(rowNumber + offset);
    row.height = height / span;
    cells.forEach(({ style }, index) => applyStyle(row.getCell(index + 1), style));
  }
  cells.forEach(({ text }, index) => {
    // 빈 칸은 빈 문자열이 아니라 빈 셀로 둔다.
    sheet.getCell(rowNumber, index + 1).value = text === '' ? null : text;
    if (span > 1) sheet.mergeCells(rowNumber, index + 1, rowNumber + span - 1, index + 1);
  });
  return rowNumber + span;
}

export function applyStyle(cell: ExcelJS.Cell, style: CellStyle): void {
  cell.font = style.font;
  cell.alignment = style.alignment;
  cell.border = style.border;
  if (style.fill) cell.fill = style.fill;
}

/** '2026-12-18' -> '20261218' */
export const compactDate = (date: string): string => date.replaceAll('-', '');

const monthDay = (date: string): string => `${monthNumberOf(date)}월 ${dayOf(date)}일`;

/** 예: 26년 12월 14일(월) ~ 12월 18일(금) */
export const longRange = (week: string): string =>
  `${week.slice(2, 4)}년 ${monthDay(week)}(월) ~ ${monthDay(weekEndOf(week))}(금)`;

const shortDotted = (date: string): string => dotted(date).slice(2);
const shortRange = (week: string): string => `${shortDotted(week)} ~ ${shortDotted(weekEndOf(week))}`;

/** 최종 엑셀의 머리글: 금주(26.12.14 ~ 26.12.18), 차주(26.12.21 ~ 26.12.25) */
export const weekHeaders = (week: string): [string, string] => [
  `금주(${shortRange(week)})`,
  `차주(${shortRange(nextWeekOf(week))})`,
];
