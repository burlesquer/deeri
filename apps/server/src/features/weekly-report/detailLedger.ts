import ExcelJS from 'exceljs';
import type { WeeklyReportEntryDto, WeeklyReportEntryStatus } from '@deeri/shared';
import { addSheetWithView } from '../../lib/xlsx.js';
import { safeFileSegment } from '../welfare/ledger.js';
import { applyStyle, boxOf, CENTER, compactDate, fillOf, font, LEFT, longRange, writeBlock, type CellStyle } from './sheet.js';
import { nextWeekOf, weekEndOf } from './week.js';

/** status가 null이면 진행상태 칸을 비운다(상태를 알 수 없는 예전 내용). */
export type DetailEntry = Pick<WeeklyReportEntryDto, 'projectName' | 'now' | 'next' | 'progress' | 'issue'> & {
  status: WeeklyReportEntryStatus | null;
};

export interface DetailPerson {
  name: string;
  entries: readonly DetailEntry[];
}

export interface DetailLedgerInput {
  week: string;
  /** 보이는 순서대로. 업무가 있는 사람만 */
  people: readonly DetailPerson[];
}

const SHEET = '주간보고';
const HEADERS = ['이름', '프로젝트', '진행사항(작업내용)', '진행상태', '차주 계획', '특이사항(이슈)'] as const;
const COLUMN_WIDTHS = [12, 22, 56, 14, 48, 26];
/** 첫 줄: 앞 네 열은 이번 주, 「차주 계획」 열은 다음 주의 날짜. 특이사항은 어느 주의 것도 아니어서 제목을 두 줄에 걸친다. */
const THIS_WEEK_RANGE = 'A1:D1';
const NEXT_WEEK_CELL = 'E1';
const ISSUE_RANGE = 'F1:F2';
const FIRST_ENTRY_ROW = 3;
const TITLE_HEIGHT = 24;

const BOX = boxOf('thin');
const TITLE: CellStyle = { font: font({ bold: true }), alignment: CENTER, border: BOX, fill: fillOf('FFD9D9D9') };
const HEADER: CellStyle = { font: font({ bold: true }), alignment: CENTER, border: BOX, fill: fillOf('FFCAEDFB') };
const MIDDLE: CellStyle = { font: font(), alignment: CENTER, border: BOX };
const TEXT: CellStyle = { font: font(), alignment: LEFT, border: BOX };

/** `{부서명}_{팀명}_주간보고_상세_YYYYMMDD.xlsx`. 날짜는 그 주의 금요일. 부서명이 비어 있으면 그 마디를 뺀다. */
export function detailLedgerFileName(team: { department: string; name: string }, week: string): string {
  const department = safeFileSegment(team.department);
  const name = safeFileSegment(team.name) || '팀';
  return `${[...(department === '' ? [] : [department]), name, '주간보고_상세', compactDate(weekEndOf(week))].join('_')}.xlsx`;
}

function statusText({ status, progress }: DetailEntry): string {
  if (status === null) return '';
  if (status === 'done') return '완료';
  return progress === null ? '진행중' : `진행중 (${progress}%)`;
}

function writeTitles(sheet: ExcelJS.Worksheet, week: string): void {
  const titles = sheet.getRow(1);
  titles.height = TITLE_HEIGHT;
  HEADERS.forEach((_header, index) => applyStyle(titles.getCell(index + 1), TITLE));
  sheet.mergeCells(THIS_WEEK_RANGE);
  sheet.getCell('A1').value = longRange(week);
  sheet.getCell(NEXT_WEEK_CELL).value = longRange(nextWeekOf(week));
  writeBlock(sheet, 2, HEADERS.map((text) => ({ text, style: HEADER })));
  const issue = sheet.getCell('F1');
  issue.value = HEADERS[5];
  applyStyle(issue, HEADER);
  sheet.mergeCells(ISSUE_RANGE);
}

/** 사람마다 업무를 한 줄씩 적는 표(이름 | 프로젝트 | 진행사항 | 진행상태 | 차주 계획 | 특이사항). 개인별 엑셀과 최종 엑셀의 프로젝트 시트가 함께 쓴다. */
export function writeDetailSheet(sheet: ExcelJS.Worksheet, week: string, people: readonly DetailPerson[]): void {
  COLUMN_WIDTHS.forEach((width, index) => {
    sheet.getColumn(index + 1).width = width;
  });
  writeTitles(sheet, week);

  let row = FIRST_ENTRY_ROW;
  for (const person of people) {
    const firstRow = row;
    for (const entry of person.entries) {
      const next = writeBlock(sheet, row, [
        { text: '', style: MIDDLE },
        { text: entry.projectName, style: MIDDLE },
        { text: entry.now, style: TEXT },
        { text: statusText(entry), style: MIDDLE },
        { text: entry.next, style: TEXT },
        { text: entry.issue, style: TEXT },
      ]);
      // 이름 칸은 그 사람의 업무 전체를 합치므로, 긴 글 때문에 합친 것은 푼다.
      if (next - row > 1) sheet.unMergeCells(row, 1, next - 1, 1);
      row = next;
    }
    if (row - firstRow > 1) sheet.mergeCells(firstRow, 1, row - 1, 1);
    sheet.getCell(firstRow, 1).value = person.name;
  }
}

/** 개인별 엑셀: 팀원이 쓴 그대로, 시트 하나에 모두 */
export async function buildDetailLedger({ week, people }: DetailLedgerInput): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  writeDetailSheet(addSheetWithView(workbook, SHEET), week, people);
  return Buffer.from(await workbook.xlsx.writeBuffer());
}
