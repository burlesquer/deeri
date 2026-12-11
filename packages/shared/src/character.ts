import { z } from 'zod';

/** 조합식 캐릭터의 부품 이름. 배열 인덱스가 곧 저장되는 값이다. */
export const CHARACTER_PARTS = {
  body: ['고스트', '냥이', '깡통봇', '버섯', '삐약이', '문어'],
  hat: ['없음', '야구모자', '실크햇', '왕관', '비니', '새싹'],
  face: ['없음', '안경', '선글라스'],
  neck: ['없음', '보타이', '넥타이'],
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
