import { CHARACTER_PARTS } from '@deeri/shared';
import { describe, expect, it } from 'vitest';
import {
  PART_TABS,
  PICKS_PER_PAGE,
  pageOfPick,
  partCountLabel,
  randomCharacter,
  sameCharacter,
  wornLines,
} from './picker-parts';

describe('character picker parts', () => {
  it('treats characters as the same only when every part matches', () => {
    const saved = { body: 6, hat: 6, face: 3, neck: 3 };

    expect(sameCharacter(saved, { ...saved })).toBe(true);
    expect(sameCharacter(saved, { ...saved, body: 0 })).toBe(false);
    expect(sameCharacter(saved, { ...saved, hat: 3 })).toBe(false);
    expect(sameCharacter(saved, { ...saved, face: 0 })).toBe(false);
    expect(sameCharacter(saved, { ...saved, neck: 0 })).toBe(false);
  });

  it('offers one tab per part, body first', () => {
    expect(PART_TABS.map((tab) => tab.id)).toEqual(['body', 'hat', 'face', 'neck']);
    expect(PART_TABS.map((tab) => tab.label)).toEqual(['캐릭터', '모자', '얼굴', '목']);
  });

  it('opens the page that holds the chosen part', () => {
    expect(pageOfPick(0)).toBe(1);
    expect(pageOfPick(PICKS_PER_PAGE - 1)).toBe(1);
    expect(pageOfPick(PICKS_PER_PAGE)).toBe(2);
    expect(pageOfPick(CHARACTER_PARTS.hat.length - 1)).toBe(2);
  });

  it('keeps every part within two pages so the pager stays short', () => {
    for (const names of Object.values(CHARACTER_PARTS)) {
      expect(Math.ceil(names.length / PICKS_PER_PAGE)).toBeLessThanOrEqual(2);
    }
  });

  it('counts bodies as kinds and accessories without the "없음" choice', () => {
    expect(partCountLabel('body')).toBe('캐릭터 12종');
    expect(partCountLabel('hat')).toBe('모자 12가지');
    expect(partCountLabel('face')).toBe('얼굴 8가지');
    expect(partCountLabel('neck')).toBe('목 6가지');
  });

  it('describes what the character wears, one line per accessory', () => {
    expect(wornLines({ body: 6, hat: 6, face: 3, neck: 3 })).toEqual({
      name: '사슴',
      lines: ['모자 · 마법사', '얼굴 · 반짝눈', '목 · 목도리'],
    });
    expect(wornLines({ body: 0, hat: 0, face: 0, neck: 0 })).toEqual({
      name: '고스트',
      lines: ['모자 · 없음', '얼굴 · 없음', '목 · 없음'],
    });
  });

  it('draws a random character inside every part list, reaching the last option', () => {
    const last = randomCharacter(() => 0.999999);
    const first = randomCharacter(() => 0);

    expect(first).toEqual({ body: 0, hat: 0, face: 0, neck: 0 });
    expect(last).toEqual({
      body: CHARACTER_PARTS.body.length - 1,
      hat: CHARACTER_PARTS.hat.length - 1,
      face: CHARACTER_PARTS.face.length - 1,
      neck: CHARACTER_PARTS.neck.length - 1,
    });
  });
});
