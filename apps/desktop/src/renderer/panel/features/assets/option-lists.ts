import { ASSET_LIMITS } from '@deeri/shared';

/**
 * 관리자 설정 › 항목 관리: 구분·용도 목록 고치기. (순수 계산)
 * 목록은 통째로 서버에 보내므로, 여기서 새 목록을 만들어 준다. 규칙은 assetOptionsSchema와 같다.
 */
export type OptionEdit = { ok: true; list: readonly string[] } | { ok: false; message: string };

export const OPTION_EMPTY_MESSAGE = '항목 이름을 입력해 주세요.';
export const OPTION_TOO_LONG_MESSAGE = `항목 이름은 ${ASSET_LIMITS.optionLabelMax}자 이하여야 합니다.`;
export const OPTION_DUPLICATE_MESSAGE = '같은 이름의 항목이 있습니다.';
export const OPTION_FULL_MESSAGE = `항목은 ${ASSET_LIMITS.optionsMax}개까지 둘 수 있습니다.`;
export const OPTION_LAST_MESSAGE = '항목이 하나는 있어야 합니다.';

/** 맨 끝에 항목을 더한다. 앞뒤 공백은 뗀다. */
export function addOption(list: readonly string[], raw: string): OptionEdit {
  const label = raw.trim();
  if (!label) return { ok: false, message: OPTION_EMPTY_MESSAGE };
  if (label.length > ASSET_LIMITS.optionLabelMax) return { ok: false, message: OPTION_TOO_LONG_MESSAGE };
  if (list.includes(label)) return { ok: false, message: OPTION_DUPLICATE_MESSAGE };
  if (list.length >= ASSET_LIMITS.optionsMax) return { ok: false, message: OPTION_FULL_MESSAGE };
  return { ok: true, list: [...list, label] };
}

/** 지울 수 있는지: 마지막 하나는 남긴다. */
export const canRemoveOption = (list: readonly string[]): boolean => list.length > 1;

/** 항목을 지운다. 이미 적힌 자산의 값은 서버에 그대로 남는다. */
export function removeOption(list: readonly string[], label: string): OptionEdit {
  if (!canRemoveOption(list)) return { ok: false, message: OPTION_LAST_MESSAGE };
  return { ok: true, list: list.filter((item) => item !== label) };
}
