import ExcelJS from 'exceljs';
import type { WeeklyReportEntryStatus } from '@deeri/shared';
import { addSheetWithView } from '../../lib/xlsx.js';
import { writeDetailSheet } from './detailLedger.js';
import { applyStyle, boxOf, CENTER, compactDate, fillOf, font, LEFT, weekHeaders, writeBlock, type CellStyle } from './sheet.js';
import { weekEndOf } from './week.js';

/** 프로젝트 시트의 한 줄: 한 사람의 글(관리자가 고친 것). status가 null이면 진행상태 칸을 비운다. */
export interface FinalRow {
  name: string;
  now: string;
  next: string;
  status: WeeklyReportEntryStatus | null;
  progress: number | null;
  issue: string;
}

export interface FinalProject {
  name: string;
  /** 보이는 순서대로, 사람마다 한 줄 */
  rows: readonly FinalRow[];
}

/** 프로젝트 전체를 한 글로 정리하던 때에 남긴 지난 취합의 내용 */
interface MergedFinalProject {
  name: string;
  people: readonly string[];
  now: string;
  next: string;
  issue: string;
}

export interface FinalLedgerInput {
  week: string;
  /** 통합 시트의 제목 앞에 붙는 이름(부서명, 없으면 팀명) */
  title: string;
  kinds: readonly { name: string; now: string; next: string }[];
  projects: readonly (FinalProject | MergedFinalProject)[];
}

/** 예전 내용은 담당자를 한 칸에 모은 한 줄로 그린다. */
const rowsOf = (project: FinalProject | MergedFinalProject): readonly FinalRow[] =>
  'rows' in project
    ? project.rows
    : [{ name: project.people.join(', '), now: project.now, next: project.next, status: null, progress: null, issue: project.issue }];

const SUMMARY_SHEET = '통합';
const FALLBACK_SHEET = '프로젝트';
const SHEET_NAME_MAX = 31;
/** 엑셀이 시트 이름에 허용하지 않는 글자와 제어 문자 */
// eslint-disable-next-line no-control-regex
const ILLEGAL_SHEET_CHARS = /[\\/*?:[\]\u0000-\u001f]/g;
const EDGE_QUOTES = /^'+|'+$/g;
/** 엑셀이 따로 쓰는 이름 */
const RESERVED_SHEET = 'history';

const SUMMARY_WIDTHS = [20, 76, 62];
const TITLE_HEIGHT = 48;

const BOX = boxOf('medium');
const TITLE: CellStyle = { font: font({ bold: true, size: 25 }), alignment: CENTER, border: BOX };
const HEADER: CellStyle = { font: font({ bold: true, size: 16 }), alignment: CENTER, border: BOX, fill: fillOf('FF92CDDC') };
const LABEL: CellStyle = { font: font({ bold: true, size: 14 }), alignment: CENTER, border: BOX };
const TEXT: CellStyle = { font: font({ size: 12 }), alignment: LEFT, border: BOX };

/** `주간보고_YYYYMMDD.xlsx`. 날짜는 그 주의 금요일 */
export const finalLedgerFileName = (week: string): string => `주간보고_${compactDate(weekEndOf(week))}.xlsx`;

function sheetNameOf(name: string): string {
  const safe = name.replace(ILLEGAL_SHEET_CHARS, '_').trim().replace(EDGE_QUOTES, '').slice(0, SHEET_NAME_MAX).replace(EDGE_QUOTES, '').trim();
  if (safe === '') return FALLBACK_SHEET;
  return safe.toLowerCase() === RESERVED_SHEET ? `${safe}_` : safe;
}

/** 프로젝트 이름을 시트 이름으로 바꾼다. "통합"이나 앞의 이름과 같으면(대소문자를 가리지 않는다) 번호를 붙인다. */
export function finalSheetNames(names: readonly string[]): string[] {
  return names.reduce<string[]>((used, name) => {
    const taken = new Set([SUMMARY_SHEET, ...used].map((item) => item.toLowerCase()));
    const base = sheetNameOf(name);
    let candidate = base;
    for (let number = 2; taken.has(candidate.toLowerCase()); number += 1) {
      const suffix = ` (${number})`;
      candidate = `${base.slice(0, SHEET_NAME_MAX - suffix.length)}${suffix}`;
    }
    return [...used, candidate];
  }, []);
}

/** 제목과 머리글을 쓴다. 본문은 3번째 줄부터다. */
function addSheet(
  workbook: ExcelJS.Workbook,
  sheetName: string,
  title: string,
  headers: readonly string[],
  widths: readonly number[],
): ExcelJS.Worksheet {
  const sheet = addSheetWithView(workbook, sheetName);
  widths.forEach((width, index) => {
    sheet.getColumn(index + 1).width = width;
  });
  const top = sheet.getRow(1);
  top.height = TITLE_HEIGHT;
  headers.forEach((_header, index) => applyStyle(top.getCell(index + 1), TITLE));
  sheet.mergeCells(1, 1, 1, headers.length);
  sheet.getCell(1, 1).value = `${title} - 주간보고서`;
  writeBlock(sheet, 2, headers.map((text) => ({ text, style: HEADER })));
  return sheet;
}

/** 최종 엑셀: 업무 구분별 "통합" 시트와, 프로젝트마다 개인별 엑셀과 같은 표의 시트(사람마다 한 줄). 모두 관리자가 정리한 글이다. */
export async function buildFinalLedger({ week, title, kinds, projects }: FinalLedgerInput): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const weeks = weekHeaders(week);

  const summary = addSheet(workbook, SUMMARY_SHEET, title, ['구분', ...weeks], SUMMARY_WIDTHS);
  kinds
    .filter((kind) => kind.now.trim() !== '' || kind.next.trim() !== '')
    .reduce(
      (row, kind) =>
        writeBlock(summary, row, [
          { text: kind.name, style: LABEL },
          { text: kind.now, style: TEXT },
          { text: kind.next, style: TEXT },
        ]),
      3,
    );

  const sheetNames = finalSheetNames(projects.map((project) => project.name));
  projects.forEach((project, index) => {
    const name = sheetNames[index] ?? FALLBACK_SHEET;
    const people = rowsOf(project).map(({ name: person, ...text }) => ({
      name: person,
      entries: [{ ...text, projectName: project.name }],
    }));
    writeDetailSheet(addSheetWithView(workbook, name), week, people);
  });
  return Buffer.from(await workbook.xlsx.writeBuffer());
}
