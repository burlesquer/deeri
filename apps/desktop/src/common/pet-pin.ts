import { petShortcutPart, type PetKey, type PetPart } from './pet-shortcut';

/**
 * 펫 고정. (순수 계산) 펫 창에서 Ctrl(맥은 Cmd) + L 로 캐릭터를, Alt(맥은 Option)를 더해 메뉴를 고정한다. 한 번 더 누르면 푼다.
 * 크기 조절처럼 말없이 바뀐다.
 * - 캐릭터: 끌어도 움직이지 않는다. 누르려다 실수로 옮기는 일을 막는다. 누르면 메뉴는 그대로 열린다.
 *   화면 구성이 바뀌어 캐릭터가 화면 밖에 놓이면 고정했어도 안으로 들여놓는다(main/windows/pet.ts).
 * - 메뉴: 펼친 채로 둔다. 캐릭터를 눌러도, Esc를 눌러도, 칩으로 패널을 열어도 접히지 않는다.
 *   단계는 오갈 수 있고, 보고 있던 단계를 기억해 숨었다 돌아오거나 앱을 다시 켰을 때 그 단계로 펼친다.
 * Ctrl(맥은 Cmd) + U 는 둘 다 한꺼번에 푼다: 고정은 같은 키로 켜고 끄고 표시도 거의 없어서, 지금 상태를 몰라도 누를 수 있는 키를 둔다.
 */
export type PetPinPart = PetPart;

export interface PetPins {
  /** 캐릭터의 자리를 고정했는지 */
  readonly character: boolean;
  /** 메뉴를 펼친 채로 고정했는지 */
  readonly menu: boolean;
  /** 고정한 메뉴가 보고 있던 단계. 단계의 이름은 펫 창(renderer/pet/menu-pin.ts)이 안다. 고정하지 않았으면 null */
  readonly menuLevel: string | null;
}

export const DEFAULT_PET_PINS: PetPins = { character: false, menu: false, menuLevel: null };

/** 기억해 둘 단계 이름의 길이 한도 */
export const PET_MENU_LEVEL_MAX_LENGTH = 32;

/** 글자 키 하나: 키의 자리(code)와 그 키가 내는 글자 */
interface LetterKey {
  code: string;
  letter: string;
}

const PIN_KEY: LetterKey = { code: 'KeyL', letter: 'l' };
const UNPIN_KEY: LetterKey = { code: 'KeyU', letter: 'u' };

// 한글 입력 상태나 맥의 Option과 함께면 같은 키가 다른 글자('ㅣ', '¬')를 낸다: 키의 자리(code)도 본다.
const pressed = (input: PetKey, wanted: LetterKey): boolean =>
  input.code === wanted.code || input.key.toLowerCase() === wanted.letter;

/** 고정을 켜고 끄는 단축키면 무엇을 고정하는지: Alt(맥은 Option)를 함께 누르면 메뉴, 아니면 캐릭터 */
export function petPinPart(input: PetKey, platform: string): PetPinPart | null {
  const part = petShortcutPart(input, platform);
  return part && pressed(input, PIN_KEY) ? part : null;
}

/** 고정을 모두 푸는 단축키인지: Ctrl(맥은 Cmd) + U. Alt(맥은 Option)를 함께 누르면 아니다. */
export const isPetUnpinKey = (input: PetKey, platform: string): boolean =>
  petShortcutPart(input, platform) === 'character' && pressed(input, UNPIN_KEY);

/** 한쪽 고정을 켜거나 끈다. 메뉴를 새로 고정하면 단계는 펫 창이 알려 줄 때까지 비워 둔다. */
export function togglePetPin(pins: PetPins, part: PetPinPart): PetPins {
  if (part === 'character') return { ...pins, character: !pins.character };
  return { ...pins, menu: !pins.menu, menuLevel: null };
}

/** 그 키를 누른 뒤의 고정. 고정을 다루는 단축키가 아니면 null. 이미 다 풀려 있어도 푸는 키는 받은 것으로 친다. */
export function petPinsAfterKey(pins: PetPins, input: PetKey, platform: string): PetPins | null {
  if (isPetUnpinKey(input, platform)) return DEFAULT_PET_PINS;
  const part = petPinPart(input, platform);
  return part ? togglePetPin(pins, part) : null;
}

const isLevelName = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= PET_MENU_LEVEL_MAX_LENGTH;

/** 고정한 메뉴가 보고 있는 단계를 기억한다. 메뉴를 고정하지 않았거나 달라진 것이 없으면 받은 값을 그대로 돌려준다. */
export function withMenuLevel(pins: PetPins, level: string): PetPins {
  if (!pins.menu || !isLevelName(level) || pins.menuLevel === level) return pins;
  return { ...pins, menuLevel: level };
}

export const samePetPins = (a: PetPins, b: PetPins): boolean =>
  a.character === b.character && a.menu === b.menu && a.menuLevel === b.menuLevel;

/** 저장해 둔 값이나 창에서 받은 값을 읽는다. true가 아니면 고정하지 않은 것이고, 고정하지 않은 메뉴에는 단계가 없다. */
export function normalizePetPins(value: unknown): PetPins {
  if (typeof value !== 'object' || value === null) return DEFAULT_PET_PINS;
  const { character, menu, menuLevel } = value as Record<string, unknown>;
  const menuPinned = menu === true;
  return {
    character: character === true,
    menu: menuPinned,
    menuLevel: menuPinned && isLevelName(menuLevel) ? menuLevel : null,
  };
}
