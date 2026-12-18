/**
 * 관리자 설정의 프로젝트·업무 구분 목록 고치기. (순수 계산)
 * 목록은 통째로 서버에 보내므로 여기서 새 목록을 만들어 준다. 새 항목은 id가 null이다.
 */
export const NAME_DUPLICATE_MESSAGE = '같은 이름이 있습니다.';

/** index번째를 한 칸 옮긴다. 끝이라 옮길 수 없으면 그대로다. */
export function moveItem<T>(list: readonly T[], index: number, step: -1 | 1): readonly T[] {
  const target = index + step;
  const [moving, swapped] = [list[index], list[target]];
  if (moving === undefined || swapped === undefined) return list;
  return list.map((item, at) => (at === index ? swapped : at === target ? moving : item));
}

/** index가 null이면 맨 끝에 더하고, 아니면 그 자리의 것을 바꾼다. */
export const upsertItem = <T>(list: readonly T[], index: number | null, item: T): readonly T[] =>
  index === null ? [...list, item] : list.map((current, at) => (at === index ? item : current));

export interface NameRule {
  /** 무엇의 이름인지 (예: 구분 이름) */
  noun: string;
  max: number;
}

/** 이름이 맞으면 null, 아니면 화면에 보여 줄 말. index는 고치는 항목의 자리(새로 더하면 null) */
export function checkName(raw: string, list: readonly { name: string }[], index: number | null, { noun, max }: NameRule): string | null {
  const name = raw.trim();
  if (name === '') return `${noun}을 입력해 주세요.`;
  if (name.length > max) return `${noun}은 ${max}자 이하여야 합니다.`;
  const taken = list.some((item, at) => at !== index && item.name.toLowerCase() === name.toLowerCase());
  return taken ? NAME_DUPLICATE_MESSAGE : null;
}
