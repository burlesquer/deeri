/** 보안 키패드(TransKey)의 키 하나. 좌표는 화면 기준 가운데 점. */
export interface TransKeyKey {
  /** onclick의 `tk.start(event, N)`에서 읽은 번호. 없으면 -1 */
  index: number;
  /** aria-label(없으면 글자) */
  label: string;
  x: number;
  y: number;
}

export type KeyMode = 'upper' | 'lower' | 'any';

const BLANK_LABEL = '빈칸';

/** 우리카드 키패드의 실제 aria-label (2026-03-17 진단 결과) */
const CHAR_LABEL_MAP: Readonly<Record<string, readonly string[]>> = {
  '!': ['느낌표', '!'],
  '@': ['골뱅이', '@'],
  '#': ['우물정', '샵', '#'],
  $: ['달러기호', '달러', '$'],
  '%': ['퍼센트', '%'],
  '^': ['꺽쇠', '^', '꺽쇠위'],
  '&': ['엠퍼샌드', '앤퍼샌드', '&'],
  '*': ['별표', '*', '애스터리스크'],
  '(': ['왼쪽괄호', '여는소괄호', '('],
  ')': ['오른쪽괄호', '닫는소괄호', ')'],
  '-': ['빼기', '-', '하이픈', '마이너스'],
  _: ['밑줄', '언더스코어', '_'],
  '=': ['등호', '='],
  '+': ['더하기', '+'],
  '[': ['왼쪽대괄호', '[', '여는대괄호'],
  ']': ['오른쪽대괄호', ']', '닫는대괄호'],
  '{': ['왼쪽중괄호', '{', '여는중괄호'],
  '}': ['오른쪽중괄호', '}', '닫는중괄호'],
  '|': ['수직막대', '|', '파이프'],
  ';': ['세미콜론', ';'],
  ':': ['콜론', ':'],
  "'": ['작은따옴표', "'", '어포스트로피'],
  '"': ['따옴표', '"', '쌍따옴표'],
  ',': ['쉼표', ',', '콤마'],
  '.': ['마침표', '.', '점'],
  '<': ['왼쪽꺽쇠괄호', '<', '꺽쇠왼쪽', '작은따옴표여는'],
  '>': ['오른쪽꺽쇠괄호', '>', '꺽쇠오른쪽'],
  '?': ['물음표', '?'],
  '/': ['슬래시', '/', '빗금'],
  '\\': ['역슬래시', '\\'],
  '~': ['물결표시', '물결표', '~', '틸드'],
  '`': ['어금기호', '`', '백틱'],
  ' ': ['스페이스바', '띄어쓰기', 'space', '스페이스'],
};

/** 숫자 줄의 기호 → 쉬프트와 함께 누를 숫자 */
export const SHIFT_NUM_MAP: Readonly<Record<string, string>> = {
  '!': '1',
  '@': '2',
  '#': '3',
  $: '4',
  '%': '5',
  '^': '6',
  '&': '7',
  '*': '8',
  '(': '9',
  ')': '0',
};

/** 글자 하나를 누르려면 키패드에서 찾아볼 라벨 후보들(앞에 있을수록 먼저 본다) */
export function getAriaLabels(char: string): readonly string[] {
  if (/^[a-z]$/.test(char)) return [char];
  // 쉬프트를 누르면 라벨이 '대문자d' 꼴로 바뀌는 경우까지 본다.
  if (/^[A-Z]$/.test(char)) {
    const lower = char.toLowerCase();
    return [lower, `대문자${lower}`, `대문자${char}`, char];
  }
  if (/^[0-9]$/.test(char)) return [char];
  return Object.hasOwn(CHAR_LABEL_MAP, char) ? (CHAR_LABEL_MAP[char] ?? [char]) : [char];
}

/**
 * 글자를 누르기 전에 키패드가 어느 상태여야 하는지.
 * 대문자는 쉬프트 켜짐, 소문자·숫자는 꺼짐(직전 대문자 때문에 켜져 있으면 끈다), 기호는 상관없음.
 */
export function requiredMode(char: string): KeyMode {
  if (/^[A-Z]$/.test(char)) return 'upper';
  if (/^[a-z0-9]$/.test(char)) return 'lower';
  return 'any';
}

/** 라벨(소문자) → 키. '빈칸'과 라벨 없는 키는 뺀다. */
export function buildLabelMap(keys: readonly TransKeyKey[]): ReadonlyMap<string, TransKeyKey> {
  return new Map(
    keys.filter((key) => key.label !== '' && key.label !== BLANK_LABEL).map((key) => [key.label.toLowerCase(), key]),
  );
}

function findByLabels(map: ReadonlyMap<string, TransKeyKey>, labels: readonly string[]): TransKeyKey | null {
  for (const label of labels) {
    const key = map.get(label.toLowerCase());
    if (key) return key;
  }
  return null;
}

/** 지금 배열에서 글자에 해당하는 키를 라벨이 정확히 같은 것으로 찾는다. */
export function findKeyForChar(keys: readonly TransKeyKey[], char: string): TransKeyKey | null {
  return (
    findByLabels(buildLabelMap(keys), getAriaLabels(char)) ??
    keys.find((key) => key.label === char || key.label.toLowerCase() === char.toLowerCase()) ??
    null
  );
}

/** 특수문자 탭처럼 라벨이 길게 붙는 배열용: 정확히 같은 라벨 → 라벨에 포함 → 글자 그대로 순으로 찾는다. */
export function findKeyLoosely(keys: readonly TransKeyKey[], char: string): TransKeyKey | null {
  const map = buildLabelMap(keys);
  for (const label of getAriaLabels(char)) {
    const lowered = label.toLowerCase();
    const key = map.get(lowered) ?? keys.find((k) => k.label !== '' && k.label.toLowerCase().includes(lowered));
    if (key) return key;
  }
  return keys.find((key) => key.label === char) ?? null;
}

/**
 * 쉬프트를 켠 뒤 누를 키를 찾는다. 기호(targetChar)의 라벨이 보이면 그것을,
 * 없으면 원래 숫자(baseChar) 키를 고른다.
 * 쉬프트 전 배열(before)은 쉬프트 후 배열에 없는 라벨을 찾을 때만 쓰이고, 겹치면 새 배열이 이긴다.
 */
export function findShiftedKey(
  before: readonly TransKeyKey[],
  shifted: readonly TransKeyKey[],
  baseChar: string,
  targetChar: string,
): TransKeyKey | null {
  const merged = new Map([...buildLabelMap(before), ...buildLabelMap(shifted)]);
  for (const label of getAriaLabels(targetChar)) {
    const lowered = label.toLowerCase();
    const key =
      merged.get(lowered) ?? shifted.find((k) => k.label !== '' && k.label.toLowerCase().includes(lowered));
    if (key) return key;
  }
  return (
    shifted.find((key) => key.label === targetChar) ??
    merged.get(baseChar.toLowerCase()) ??
    shifted.find((key) => key.label === baseChar) ??
    shifted.find((key) => key.label.includes(baseChar)) ??
    null
  );
}

/** 페이지 안에서 키를 누른 결과가 성공인지('ok:'로 시작) */
export function isClickOk(result: unknown): boolean {
  return typeof result === 'string' && result.startsWith('ok');
}
