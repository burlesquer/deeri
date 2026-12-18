import ExcelJS from 'exceljs';
import { addSheetWithView, wrappedLines } from '../../lib/xlsx.js';
import { safeFileSegment } from '../welfare/ledger.js';

/** 자산 한 건. 시트 1 "자산취합"에는 모두 들어가고, reissue인 것은 시트 2 "자산코드 재발급필요"에도 들어간다. */
export interface AssetLedgerRow {
  category: string;
  /** reissue이면 비어 있을 수 있다(빈 칸으로 적는다) */
  assetCode: string;
  /** 실명(없으면 닉네임) 또는 '공용' */
  user: string;
  purpose: string;
  note: string;
  reissue: boolean;
  request: string;
  serial: string;
}

export interface AssetLedgerInput {
  department: string;
  teamName: string;
  /** 자산 관리자의 실명(없으면 닉네임) */
  managerName: string;
  assets: readonly AssetLedgerRow[];
}

// 시트 이름, 머리글, 안내 문구, 색, 열 너비는 회사 양식(자산 취합 관리대장.xlsx)을 그대로 따른다.
export const ASSET_SHEET = '자산취합';
export const REISSUE_SHEET = '자산코드 재발급필요';
export const ASSET_HEADERS = ['구분', '자산코드', '부서', '사용자', '담당자', '용도', '비고'] as const;
export const REISSUE_HEADERS = ['구분', '자산코드', '부서', '사용자', '재발급 요청', '시리얼번호'] as const;
export const CODE_NOTE = '※자산코드는 자산물품 뒷면 부착스티커 바코드 번호를 의미함';
/** 양식에서는 앞부분만 굵은 글씨다. */
const SERIAL_NOTE_BOLD = '자산코드 미부착';
const SERIAL_NOTE_REST = '건은 시리얼 번호 같이 전달 요청 드립니다.';
export const SERIAL_NOTE = `${SERIAL_NOTE_BOLD}${SERIAL_NOTE_REST}`;

const ASSET_NOTE_CELL = 'H1';
const REISSUE_NOTE_CELL = 'G1';
const SERIAL_NOTE_CELL = 'G2';
const SERIAL_NOTE_RANGE = 'G2:L2';

const FONT_NAME = '맑은 고딕';
const NOTE_FONT_NAME = 'Calibri';
const FONT_SIZE = 11;
const BLACK = 'FF000000';
const HEADER_FILL = 'FFE2EFD9';
const ROW_HEIGHT = 16.5;
/** 글이 칸보다 길어 여러 줄로 접힐 때: 글자 크기에 대한 한 줄의 높이와 위아래 여백 */
const LINE_HEIGHT_RATIO = 1.65;
const CELL_PADDING = 8;
/** 엑셀이 허용하는 줄 높이의 한계(pt) */
const ROW_HEIGHT_MAX = 409;
const DEFAULT_COLUMN_WIDTH = 14.44140625;
/** 안내 문구가 놓이는 열과 그 오른쪽 열의 너비 */
const NARROW_WIDTH = 8.6640625;
const LAST_COLUMN = 12;
const ASSET_COLUMN_WIDTHS = [12.44140625, 14.6640625, 20.44140625, 12.44140625, 12.44140625, 15.6640625, 32];
const REISSUE_COLUMN_WIDTHS = [12.33203125, 14.6640625, 22, 12.88671875, 21.33203125, 25.44140625];

const thin: Partial<ExcelJS.Border> = { style: 'thin', color: { argb: BLACK } };
const BOX: Partial<ExcelJS.Borders> = { top: thin, bottom: thin, left: thin, right: thin };
const CENTER: Partial<ExcelJS.Alignment> = { horizontal: 'center', vertical: 'middle' };
/** 본문 칸: 열보다 긴 글은 줄을 바꿔 모두 보이게 한다. */
const CENTER_WRAP: Partial<ExcelJS.Alignment> = { ...CENTER, wrapText: true };
const font = (overrides: Partial<ExcelJS.Font> = {}): Partial<ExcelJS.Font> => ({
  name: FONT_NAME,
  size: FONT_SIZE,
  color: { argb: BLACK },
  ...overrides,
});

/** 부서 칸: `부서명 팀명`. 부서명이 비어 있으면 팀명만 */
export function departmentLabel(department: string, teamName: string): string {
  return [department.trim(), teamName.trim()].filter((part) => part !== '').join(' ');
}

/** `{부서명}_{팀명}_자산 취합 관리대장.xlsx`. 부서명이 비어 있으면 그 마디를 뺀다. */
export function assetLedgerFileName(department: string, teamName: string): string {
  const safeDepartment = safeFileSegment(department);
  const safeTeam = safeFileSegment(teamName) || '팀';
  return [...(safeDepartment === '' ? [] : [safeDepartment]), safeTeam, '자산 취합 관리대장.xlsx'].join('_');
}

function addSheet(workbook: ExcelJS.Workbook, name: string, widths: readonly number[]): ExcelJS.Worksheet {
  const sheet = addSheetWithView(workbook, name);
  sheet.properties.defaultRowHeight = ROW_HEIGHT;
  sheet.properties.defaultColWidth = DEFAULT_COLUMN_WIDTH;
  for (let column = 1; column <= LAST_COLUMN; column += 1) {
    sheet.getColumn(column).width = widths[column - 1] ?? NARROW_WIDTH;
  }
  return sheet;
}

function writeRow(
  sheet: ExcelJS.Worksheet,
  rowNumber: number,
  values: readonly string[],
  isHeader: boolean,
): void {
  const row = sheet.getRow(rowNumber);
  // 머리글은 양식 그대로 한 줄이다. 본문은 가장 긴 글이 접히는 줄 수만큼 높인다.
  const lines = isHeader
    ? 1
    : Math.max(1, ...values.map((value, index) => wrappedLines(value, { width: sheet.getColumn(index + 1).width ?? 1 })));
  row.height = lines > 1 ? Math.min(ROW_HEIGHT_MAX, lines * FONT_SIZE * LINE_HEIGHT_RATIO + CELL_PADDING) : ROW_HEIGHT;
  values.forEach((value, index) => {
    const cell = row.getCell(index + 1);
    // 빈 칸은 빈 문자열이 아니라 빈 셀로 둔다.
    cell.value = value === '' ? null : value;
    cell.font = font();
    cell.alignment = isHeader ? CENTER : CENTER_WRAP;
    cell.border = BOX;
    if (isHeader) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: HEADER_FILL } };
  });
}

function writeNote(sheet: ExcelJS.Worksheet, address: string): void {
  const cell = sheet.getCell(address);
  cell.value = CODE_NOTE;
  cell.font = font({ name: NOTE_FONT_NAME });
  cell.alignment = { vertical: 'middle' };
}

function writeAssetSheet(workbook: ExcelJS.Workbook, input: AssetLedgerInput, department: string): void {
  const sheet = addSheet(workbook, ASSET_SHEET, ASSET_COLUMN_WIDTHS);
  writeRow(sheet, 1, ASSET_HEADERS, true);
  writeNote(sheet, ASSET_NOTE_CELL);
  input.assets.forEach((asset, index) =>
    writeRow(
      sheet,
      index + 2,
      [asset.category, asset.assetCode, department, asset.user, input.managerName, asset.purpose, asset.note],
      false,
    ),
  );
}

function writeReissueSheet(workbook: ExcelJS.Workbook, input: AssetLedgerInput, department: string): void {
  const sheet = addSheet(workbook, REISSUE_SHEET, REISSUE_COLUMN_WIDTHS);
  writeRow(sheet, 1, REISSUE_HEADERS, true);
  writeNote(sheet, REISSUE_NOTE_CELL);
  sheet.mergeCells(SERIAL_NOTE_RANGE);
  const serialNote = sheet.getCell(SERIAL_NOTE_CELL);
  serialNote.value = {
    richText: [
      { font: font({ bold: true }), text: SERIAL_NOTE_BOLD },
      { font: font(), text: SERIAL_NOTE_REST },
    ],
  };
  serialNote.font = font();
  serialNote.alignment = CENTER;
  sheet.getRow(2).height = ROW_HEIGHT;
  input.assets
    .filter((asset) => asset.reissue)
    .forEach((asset, index) =>
      writeRow(
        sheet,
        index + 2,
        [asset.category, asset.assetCode, department, asset.user, asset.request, asset.serial],
        false,
      ),
    );
}

/** 자산 취합 관리대장 엑셀. 시트는 "자산취합"(모든 자산)과 "자산코드 재발급필요"(reissue인 자산만) 둘이다. */
export async function buildAssetLedger(input: AssetLedgerInput): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const department = departmentLabel(input.department, input.teamName);
  writeAssetSheet(workbook, input, department);
  writeReissueSheet(workbook, input, department);
  return Buffer.from(await workbook.xlsx.writeBuffer());
}
