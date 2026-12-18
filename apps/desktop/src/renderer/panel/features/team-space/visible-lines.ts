import { TEXT_LINE_HEIGHT } from './team-space-layout';

/**
 * 여러 줄 입력칸의 줄 수를 화면에 보이는 줄(저절로 접힌 줄 포함)로 세고 제한한다.
 * 줄바꿈만 세면 「7 / 7줄」인데 아홉 줄이 보이는 일이 생긴다.
 */
export interface InputLimits {
  /** 줄바꿈을 포함한 글자 수 */
  chars: number;
  /** 보이는 줄 수 */
  lines: number;
  countLines: (text: string) => number;
}

const isHighSurrogate = (code: number): boolean => code >= 0xd800 && code <= 0xdbff;
const isLowSurrogate = (code: number): boolean => code >= 0xdc00 && code <= 0xdfff;

/** 두 글이 앞에서부터 같은 길이 */
function commonPrefix(a: string, b: string): number {
  const max = Math.min(a.length, b.length);
  let length = 0;
  while (length < max && a[length] === b[length]) length += 1;
  return length;
}

/** 앞의 skip자를 빼고 뒤에서부터 같은 길이 */
function commonSuffix(a: string, b: string, skip: number): number {
  const max = Math.min(a.length, b.length) - skip;
  let length = 0;
  while (length < max && a[a.length - 1 - length] === b[b.length - 1 - length]) length += 1;
  return length;
}

/**
 * 입력칸에 새로 들어온 글을 제한에 맞춘다. 줄바꿈은 \n으로, 탭은 빈칸으로 바꾼다(탭은 화면에서 폭이 정해지지 않는다).
 * 넘치면 이번에 넣은 부분만 들어가는 데까지 받는다: 가운데에 넣어도 이미 쓴 뒷부분은 잘리지 않는다.
 */
export function fitInput(previous: string, typed: string, limits: InputLimits): string {
  const next = typed.replace(/\r\n?/g, '\n').replace(/\t/g, ' ');
  const fits = (text: string): boolean => text.length <= limits.chars && limits.countLines(text) <= limits.lines;
  if (fits(next)) return next;
  // 이미 넘쳐 있던 글은 줄이는 것만 받는다.
  if (!fits(previous)) return next.length < previous.length ? next : previous;

  // 이모지는 글자 둘로 되어 있고 앞 절반이 같은 것이 많다: 경계가 이모지 가운데면 통째로 새로 넣은 부분에 넣는다.
  const prefix = commonPrefix(previous, next);
  const start = prefix > 0 && isHighSurrogate(next.charCodeAt(prefix - 1)) ? prefix - 1 : prefix;
  const suffixStart = next.length - commonSuffix(previous, next, start);
  const end = isLowSurrogate(next.charCodeAt(suffixStart)) ? suffixStart + 1 : suffixStart;
  const withInserted = (length: number): string => next.slice(0, start + length) + next.slice(end);
  let low = 0;
  let high = end - start;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (fits(withInserted(middle))) low = middle;
    else high = middle - 1;
  }
  // 이모지를 반으로 자르지 않는다.
  if (low > 0 && isHighSurrogate(next.charCodeAt(start + low - 1))) low -= 1;
  return low > 0 ? withInserted(low) : previous;
}

let probe: HTMLTextAreaElement | null = null;

/** 줄 수를 재는 숨은 입력칸. 글 보기·글쓰기의 내용과 같은 글꼴과 줄바꿈 규칙(team-space.css의 .space-wrap)을 쓴다. */
function probeElement(): HTMLTextAreaElement {
  if (probe) return probe;
  const element = document.createElement('textarea');
  element.setAttribute('aria-hidden', 'true');
  element.tabIndex = -1;
  element.readOnly = true;
  Object.assign(element.style, {
    position: 'fixed',
    top: '0',
    left: '0',
    height: '0',
    minHeight: '0',
    margin: '0',
    padding: '0',
    border: '0',
    boxSizing: 'content-box',
    overflow: 'hidden',
    visibility: 'hidden',
    pointerEvents: 'none',
    fontFamily: 'var(--font-body)',
    fontSize: 'var(--text-body)',
    letterSpacing: 'normal',
    lineHeight: `${TEXT_LINE_HEIGHT}px`,
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-all',
    overflowWrap: 'anywhere',
    tabSize: '1',
  });
  document.body.append(element);
  probe = element;
  return element;
}

/** 본문 글꼴로 width(px) 폭에 적었을 때 보이는 줄 수. 빈 글과 끝의 빈 줄도 한 줄로 센다. */
export function countVisibleLines(text: string, width: number): number {
  const element = probeElement();
  element.style.width = `${width}px`;
  element.value = text;
  return Math.max(1, Math.round(element.scrollHeight / TEXT_LINE_HEIGHT));
}
