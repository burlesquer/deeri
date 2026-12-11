const SUFFIX_PATTERN = /^\d{4}$/;
/** 카드번호 모양의 덩어리: 숫자와 가림 문자가 공백/하이픈 하나로 이어진 것 */
const CARD_LIKE_RUN = /[0-9*xX●•○]+(?:[ -][0-9*xX●•○]+)*/g;
/** 구분자를 뺀 카드번호 길이(가림 문자 포함). 실제 표기는 `5532-****-****-1234`로 16자다. */
const MIN_CARD_NUMBER_LENGTH = 14;
const MAX_CARD_NUMBER_LENGTH = 19;
/** 이보다 긴 글자는 카드 한 장을 가리키는 링크가 아니라 영역 전체일 가능성이 높다. */
const MAX_LINK_TEXT_LENGTH = 80;

export interface SelectSnapshot {
  /** document.querySelectorAll('select') 안에서의 순서 */
  selectIndex: number;
  options: readonly { value: string; text: string }[];
}

export interface LinkSnapshot {
  /** document.querySelectorAll('a') 안에서의 순서 */
  index: number;
  text: string;
}

export type CardOptionPick =
  | { kind: 'found'; selectIndex: number; optionIndex: number; value: string }
  | { kind: 'none' }
  | { kind: 'ambiguous' };

export type CardLinkPick = { kind: 'found'; index: number; text: string } | { kind: 'none' } | { kind: 'ambiguous' };

/** 마크업 때문에 번호 사이에 끼어든 줄바꿈·공백을 정리한다(`5532-****-****-\n 1234` → `5532-****-****-1234`). */
function normalize(raw: string): string {
  return raw.replace(/\s*-\s*/g, '-').replace(/\s+/g, ' ');
}

/**
 * raw 안에 "카드번호 모양"의 덩어리가 있고, 그 번호의 마지막 네 자리가 suffix인지 본다.
 *
 * - 번호의 끝에서만 맞춘다. 번호 가운데에 같은 숫자가 있는 남의 카드는 맞지 않는다.
 * - 카드번호 모양(구분자를 빼고 14~19자, 숫자 네 자리로 끝남)이 아닌 글자는 숫자가 우연히 같아도 맞지 않는다.
 *   날짜·건수·금액·전화번호 같은 글자를 카드로 착각하지 않기 위해서다.
 */
export function matchesCardSuffix(raw: string, suffix: string): boolean {
  if (!SUFFIX_PATTERN.test(suffix)) return false;
  return (normalize(raw).match(CARD_LIKE_RUN) ?? [])
    .map((run) => run.replace(/[ -]/g, ''))
    .some(
      (run) =>
        run.length >= MIN_CARD_NUMBER_LENGTH &&
        run.length <= MAX_CARD_NUMBER_LENGTH &&
        /\d{4}$/.test(run) &&
        run.endsWith(suffix),
    );
}

/**
 * 카드 선택 상자에서 suffix로 끝나는 옵션을 고른다.
 * 맞는 옵션이 있는 첫 select를 쓰고, 그 안에서 서로 다른 옵션이 둘 이상 맞으면 고르지 않는다.
 */
export function pickCardOption(selects: readonly SelectSnapshot[], suffix: string): CardOptionPick {
  for (const select of selects) {
    const matches = select.options
      .map((option, optionIndex) => ({ ...option, optionIndex }))
      .filter((option) => matchesCardSuffix(option.text, suffix) || matchesCardSuffix(option.value, suffix));
    const first = matches[0];
    if (first === undefined) continue;
    if (matches.length > 1) return { kind: 'ambiguous' };
    return { kind: 'found', selectIndex: select.selectIndex, optionIndex: first.optionIndex, value: first.value };
  }
  return { kind: 'none' };
}

/** 카드 링크 가운데 suffix로 끝나는 것을 고른다. 글자가 서로 다른 링크가 둘 이상 맞으면 고르지 않는다. */
export function pickCardLink(links: readonly LinkSnapshot[], suffix: string): CardLinkPick {
  const matches = links.filter(
    (link) => link.text.length <= MAX_LINK_TEXT_LENGTH && matchesCardSuffix(link.text, suffix),
  );
  const first = matches[0];
  if (first === undefined) return { kind: 'none' };
  if (matches.some((link) => link.text !== first.text)) return { kind: 'ambiguous' };
  return { kind: 'found', index: first.index, text: first.text };
}
