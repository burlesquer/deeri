import { CHARACTER_PARTS, type Character, type CharacterPart } from '@deeri/shared';
import type { TabItem } from '../../../shared/ui/Tabs';

/** 고르는 화면의 탭. 순서대로 캐릭터, 모자, 얼굴, 목 */
export const PART_TABS: readonly TabItem<CharacterPart>[] = [
  { id: 'body', label: '캐릭터' },
  { id: 'hat', label: '모자' },
  { id: 'face', label: '얼굴' },
  { id: 'neck', label: '목' },
];

/** 한 쪽에 놓는 그림 수: 다섯 칸씩 두 줄 */
export const PICK_COLUMNS = 5;
export const PICKS_PER_PAGE = PICK_COLUMNS * 2;

const ACCESSORIES: readonly CharacterPart[] = ['hat', 'face', 'neck'];

const labelOf = (part: CharacterPart): string => PART_TABS.find((tab) => tab.id === part)?.label ?? '';

/** 부품이 모두 같은 캐릭터인지 */
export const sameCharacter = (a: Character, b: Character): boolean =>
  a.body === b.body && a.hat === b.hat && a.face === b.face && a.neck === b.neck;

/** 그 번호의 부품이 놓인 쪽(1부터) */
export const pageOfPick = (index: number): number => Math.floor(index / PICKS_PER_PAGE) + 1;

/** 목록 제목. 캐릭터는 종, 아이템은 "없음"을 뺀 가짓수로 센다. */
export function partCountLabel(part: CharacterPart): string {
  const count = CHARACTER_PARTS[part].length;
  return part === 'body' ? `${labelOf(part)} ${count}종` : `${labelOf(part)} ${count - 1}가지`;
}

export interface WornLines {
  /** 캐릭터 이름 */
  name: string;
  /** 아이템마다 한 줄: "모자 · 마법사" */
  lines: readonly string[];
}

/** 미리보기 옆에 적는, 지금 고른 것 */
export function wornLines(character: Character): WornLines {
  return {
    name: CHARACTER_PARTS.body[character.body] ?? '',
    lines: ACCESSORIES.map((part) => `${labelOf(part)} · ${CHARACTER_PARTS[part][character[part]] ?? ''}`),
  };
}

/** 부품마다 무작위로 하나씩 고른 새 캐릭터 */
export function randomCharacter(random: () => number = Math.random): Character {
  const pick = (part: CharacterPart): number => Math.floor(random() * CHARACTER_PARTS[part].length);
  return { body: pick('body'), hat: pick('hat'), face: pick('face'), neck: pick('neck') };
}
