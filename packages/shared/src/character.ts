import { z } from 'zod';

/**
 * 조합식 캐릭터의 부품 이름. 배열 인덱스가 곧 저장되는 값이다.
 * 새 부품은 반드시 맨 뒤에 붙인다(순서를 바꾸면 저장된 캐릭터가 달라진다). 붙였으면 CHARACTER_SET을 올리고
 * CHARACTER_SET_SIZES에 그 판의 부품 수를 적는다: 옛 앱은 모르는 번호를 받으면 응답 전체를 읽지 못한다.
 */
export const CHARACTER_PARTS = {
  body: ['고스트', '냥이', '깡통봇', '버섯', '삐약이', '문어', '사슴', '곰', '토끼', '펭귄', '개구리', '강아지'],
  hat: ['없음', '야구모자', '실크햇', '왕관', '비니', '새싹', '마법사', '요리사', '고깔', '안전모', '천사링', '학사모', '리본'],
  face: ['없음', '안경', '선글라스', '반짝눈', '윙크', '볼터치', '외알안경', '안대', '콧수염'],
  neck: ['없음', '보타이', '넥타이', '목도리', '사원증', '반다나', '방울'],
} as const;

export type CharacterPart = keyof typeof CHARACTER_PARTS;

const partIndex = (part: CharacterPart) =>
  z
    .number()
    .int()
    .min(0)
    .max(CHARACTER_PARTS[part].length - 1);

export const characterSchema = z.object({
  body: partIndex('body'),
  hat: partIndex('hat'),
  face: partIndex('face'),
  neck: partIndex('neck'),
});

export type Character = z.infer<typeof characterSchema>;

export const DEFAULT_CHARACTER: Character = { body: 0, hat: 0, face: 0, neck: 0 };

// ---------- 부품 판(옛 앱과의 호환) ----------

/** 앱이 요청마다 붙여, 자기가 아는 부품 판을 알린다. 없으면 1판(0.1.18까지의 앱)이다. */
export const CHARACTER_SET_HEADER = 'x-deeri-character-set';
/** 지금의 부품 판. 1판: 캐릭터 6 · 모자 6 · 얼굴 3 · 목 3. 2판: 12 · 13 · 9 · 7 */
export const CHARACTER_SET = 2;

type PartSizes = Readonly<Record<CharacterPart, number>>;

/** 판마다 알고 있는 부품 수. 마지막 판은 CHARACTER_PARTS와 같다. */
export const CHARACTER_SET_SIZES: Readonly<Record<number, PartSizes>> = {
  1: { body: 6, hat: 6, face: 3, neck: 3 },
  2: {
    body: CHARACTER_PARTS.body.length,
    hat: CHARACTER_PARTS.hat.length,
    face: CHARACTER_PARTS.face.length,
    neck: CHARACTER_PARTS.neck.length,
  },
};

const FIRST_CHARACTER_SET = 1;

/** 헤더 값을 읽는다. 없거나 모르는 값이면 1판, 지금보다 높으면 지금 판으로 본다. */
export function parseCharacterSet(value: unknown): number {
  const set = typeof value === 'string' && /^\d{1,3}$/.test(value) ? Number(value) : FIRST_CHARACTER_SET;
  return Math.min(Math.max(set, FIRST_CHARACTER_SET), CHARACTER_SET);
}

/**
 * 그 판의 앱이 읽을 수 있는 캐릭터로 바꾼다: 모르는 부품은 0번(고스트 / 없음)으로 내린다.
 * 지금 판이면 받은 것을 그대로 돌려준다.
 */
export function characterForSet(character: Character, set: number): Character {
  const sizes = CHARACTER_SET_SIZES[set];
  if (!sizes || set >= CHARACTER_SET) return character;
  const known = (part: CharacterPart): number => (character[part] < sizes[part] ? character[part] : 0);
  return { body: known('body'), hat: known('hat'), face: known('face'), neck: known('neck') };
}
