import ExcelJS from 'exceljs';
import { applyStyle, boxOf, CENTER, compactDate, fillOf, font, LEFT, weekHeaders, writeBlock, type CellStyle } from './sheet.js';
import { weekEndOf } from './week.js';

export interface FinalLedgerInput {
  week: string;
  /** 통합 시트의 제목 앞에 붙는 이름(부서명, 없으면 팀명) */
  title: string;
  kinds: readonly { name: string; now: string; next: string }[];
  projects: readonly { name: string; people: readonly string[]; now: string; next: string; issue: string }[];
}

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
const PROJECT_WIDTHS = [18, 70, 56, 28];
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
  const sheet = workbook.addWorksheet(sheetName);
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

/** 최종 엑셀: 업무 구분별 "통합" 시트와 프로젝트마다 한 시트. 모두 관리자가 정리한 글이다. */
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
    const sheet = addSheet(workbook, name, project.name, ['담당자', ...weeks, '특이사항'], PROJECT_WIDTHS);
    writeBlock(sheet, 3, [
      { text: project.people.join('\n'), style: LABEL },
      { text: project.now, style: TEXT },
      { text: project.next, style: TEXT },
      { text: project.issue, style: TEXT },
    ]);
  });
  return Buffer.from(await workbook.xlsx.writeBuffer());
}
