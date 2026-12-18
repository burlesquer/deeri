/**
 * 긴 글을 정해진 상자에 들어가는 만큼씩 쪽으로 나눈다. (순수 계산)
 * 글자 폭은 작은 비트맵 글꼴(Galmuri11, 12px)의 가장 넓은 값으로 어림하므로, 실제로는 조금 남을 수 있어도 넘치지는 않는다.
 * 보이는 쪽(CSS)은 아무 글자에서나 줄을 접어야 한다(word-break: break-all).
 */
export const LINE_HEIGHT = 18;
const WIDE_GLYPH = 12;
const NARROW_GLYPH = 8;

const glyphWidth = (glyph: string): number => ((glyph.codePointAt(0) ?? 0) < 0x250 ? NARROW_GLYPH : WIDE_GLYPH);
export const textWidth = (text: string): number => [...text].reduce((sum, glyph) => sum + glyphWidth(glyph), 0);

/** 화면에 보이는 한 줄 */
export interface TextRow {
  text: string;
  /** 원래 글의 줄이 여기서 끝나는지. false면 폭이 모자라 접힌 것이다. */
  ends: boolean;
}

function foldLine(line: string, width: number): TextRow[] {
  const folded = [...line].reduce<{ rows: string[]; current: string; used: number }>(
    ({ rows, current, used }, glyph) => {
      const next = glyphWidth(glyph);
      return current !== '' && used + next > width
        ? { rows: [...rows, current], current: glyph, used: next }
        : { rows, current: current + glyph, used: used + next };
    },
    { rows: [], current: '', used: 0 },
  );
  return [...folded.rows.map((text) => ({ text, ends: false })), { text: folded.current, ends: true }];
}

export const wrapRows = (text: string, width: number): readonly TextRow[] =>
  text.split('\n').flatMap((line) => foldLine(line, width));

const joinRows = (rows: readonly TextRow[]): string =>
  rows.map((row, index) => `${row.text}${row.ends && index < rows.length - 1 ? '\n' : ''}`).join('');

export interface TextBlock {
  key: string;
  text: string;
  /** 글 말고 이 덩어리가 차지하는 높이(제목, 안쪽 여백, 테두리) */
  overhead: number;
  /** 쪽의 첫 덩어리일 때의 높이: 앞 덩어리와 함께 쓰던 머리가 다시 그려지면 더 크다. 없으면 overhead와 같다. */
  freshOverhead?: number;
}

export interface TextPart {
  key: string;
  text: string;
  /** 앞쪽에서 이어지는 글인지 */
  continued: boolean;
}

export interface TextBox {
  width: number;
  height: number;
}

interface Progress {
  pages: readonly (readonly TextPart[])[];
  page: readonly TextPart[];
  left: number;
}

/** 다음 덩어리를 놓는다. 한 쪽에 다 들어가면 쪽을 넘겨서라도 통째로 두고, 한 쪽보다 길 때만 나눈다. */
function place(progress: Progress, block: TextBlock, box: TextBox): Progress {
  const rows = wrapRows(block.text, box.width);
  const overheadAt = (fresh: boolean): number => (fresh ? (block.freshOverhead ?? block.overhead) : block.overhead);
  const perPage = Math.max(1, Math.floor((box.height - overheadAt(true)) / LINE_HEIGHT));
  const turn = ({ pages, page }: Progress): Progress => ({ pages: [...pages, page], page: [], left: box.height });

  const step = (state: Progress, rest: readonly TextRow[], continued: boolean): Progress => {
    if (rest.length === 0) return state;
    const room = Math.floor((state.left - block.overhead) / LINE_HEIGHT);
    const fresh = state.page.length === 0;
    if (!fresh && room < Math.min(rest.length, perPage)) return step(turn(state), rest, continued);
    const taken = rest.slice(0, fresh ? perPage : room);
    const part = { key: block.key, text: joinRows(taken), continued };
    const placed = { ...state, page: [...state.page, part], left: state.left - overheadAt(fresh) - taken.length * LINE_HEIGHT };
    return step(placed, rest.slice(taken.length), true);
  };
  return step(progress, rows, false);
}

/** 빈 글은 건너뛴다. 글이 하나도 없어도 빈 쪽 하나를 돌려준다. */
export function paginateText(blocks: readonly TextBlock[], box: TextBox): readonly (readonly TextPart[])[] {
  const start: Progress = { pages: [], page: [], left: box.height };
  const { pages, page } = blocks
    .filter((block) => block.text.trim() !== '')
    .reduce((progress, block) => place(progress, block, box), start);
  return page.length > 0 || pages.length === 0 ? [...pages, page] : pages;
}
