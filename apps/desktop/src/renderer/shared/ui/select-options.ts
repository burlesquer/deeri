/** 드롭다운의 선택지. (순수 계산) 글자만 주면 값과 보이는 이름이 같다. */
export interface SelectOption {
  value: string;
  label: string;
}

export type SelectOptionInput = string | SelectOption;

export const toSelectOptions = (options: readonly SelectOptionInput[]): readonly SelectOption[] =>
  options.map((option) => (typeof option === 'string' ? { value: option, label: option } : option));

/**
 * 지금 값이 선택지에 없으면(아직 고르지 않았거나, 고른 뒤에 그 항목이 목록에서 지워졌다) 맨 위에 "선택" 자리를 둔다.
 * 그 자리는 다시 고를 수 없고, 값은 빈 글자다: 없는 값을 고른 것처럼 보이지 않게 한다.
 */
export const needsPlaceholder = (value: string, options: readonly SelectOption[]): boolean =>
  !options.some((option) => option.value === value);

/** select에 실제로 넣을 값: 선택지에 없는 값은 "선택" 자리(빈 글자)로 보인다. */
export const shownSelectValue = (value: string, options: readonly SelectOption[]): string =>
  needsPlaceholder(value, options) ? '' : value;
