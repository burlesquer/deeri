import type ExcelJS from 'exceljs';

/** 엑셀 파일들이 함께 쓰는 시트 만들기와 줄 수 어림 */

/**
 * 시트를 더한다. 보기 정보를 꼭 넣는다: 보기가 없는 시트는 화면 배율이 100%가 아닌 PC의 엑셀이
 * 줄 높이를 그만큼 줄여서 연다(배율 125%면 0.8배). 그러면 높이를 맞춰 둔 칸의 글이 잘린다.
 */
export const addSheetWithView = (workbook: ExcelJS.Workbook, name: string): ExcelJS.Worksheet =>
  workbook.addWorksheet(name, { views: [{}] });

/** 엑셀의 열 너비는 11pt 글자를 기준으로 센다. */
const BASE_FONT_SIZE = 11;
const BOLD_RATIO = 1.1;

// 맑은 고딕 11pt 글자의 폭(열 너비 단위). 엑셀에서 잰 값을 다섯 갈래로 묶고, 모자라지 않게 조금 넉넉히 잡았다.
const WIDE_WIDTH = 1.91;
const HUGE_WIDTH = 1.84;
const BIG_WIDTH = 1.53;
const PLAIN_WIDTH = 1.15;
const NARROW_WIDTH = 0.78;
const LAST_ASCII = 0x7e;
const HUGE_CHARS = new Set('%&@MWm');
const BIG_CHARS = new Set('ABCDEFGHJKLNOPQRSTUVXYZ#+<=>\\^~w');
const NARROW_CHARS = new Set(" !'()*,-./:;I[]`fijlrt{|}");

function charWidth(char: string): number {
  // 한글, 한자, 기호처럼 영문 밖의 글자는 모두 넓은 글자로 센다.
  if ((char.codePointAt(0) ?? 0) > LAST_ASCII) return WIDE_WIDTH;
  if (HUGE_CHARS.has(char)) return HUGE_WIDTH;
  if (BIG_CHARS.has(char)) return BIG_WIDTH;
  return NARROW_CHARS.has(char) ? NARROW_WIDTH : PLAIN_WIDTH;
}

const widthOf = (text: string): number => [...text].reduce((sum, char) => sum + charWidth(char), 0);

/** 한 문단이 그 너비에서 몇 줄로 접히는가. 엑셀처럼 낱말에서 줄을 바꾸고, 한 줄보다 긴 낱말은 글자에서 끊는다. */
function paragraphLines(paragraph: string, available: number): number {
  let lines = 1;
  let used = 0;
  // 낱말과 그 뒤의 공백을 한 토막으로 본다. 줄 끝의 공백은 자리를 차지하지 않는다.
  for (const token of paragraph.match(/[^ ]+ *| +/g) ?? []) {
    const word = widthOf(token.trimEnd());
    if (used + word <= available) {
      used += widthOf(token);
    } else if (word <= available) {
      lines += 1;
      used = widthOf(token);
    } else {
      if (used > 0) lines += 1;
      used = 0;
      for (const char of token) {
        const width = charWidth(char);
        if (used > 0 && used + width > available) {
          lines += 1;
          used = 0;
        }
        used += width;
      }
    }
  }
  return lines;
}

export interface TextShape {
  /** 열 너비 */
  width: number;
  fontSize?: number;
  bold?: boolean;
}

/** 줄바꿈하는 칸에서 글이 차지하는 줄 수 (어림. 엑셀보다 적게 세지 않도록 넉넉히 센다) */
export function wrappedLines(text: string, { width, fontSize = BASE_FONT_SIZE, bold = false }: TextShape): number {
  const scale = (fontSize / BASE_FONT_SIZE) * (bold ? BOLD_RATIO : 1);
  const available = Math.max(1, width / scale);
  return text.split('\n').reduce((sum, paragraph) => sum + paragraphLines(paragraph, available), 0);
}
