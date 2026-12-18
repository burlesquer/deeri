import { describe, expect, it } from 'vitest';
import { fitsBubble, petTellSchema } from './pet-bubble';

describe('fitsBubble', () => {
  it('takes up to three lines of twelve characters', () => {
    expect(fitsBubble('바꾼 값이 없어요.')).toBe(true);
    expect(fitsBubble('관리자 권한을\n넘긴 뒤에 해제해\n주세요.')).toBe(true);
    expect(fitsBubble('가'.repeat(12))).toBe(true);
  });

  it('refuses a long line, a fourth line and an empty line', () => {
    expect(fitsBubble('가'.repeat(13))).toBe(false);
    expect(fitsBubble('가\n나\n다\n라')).toBe(false);
    expect(fitsBubble('')).toBe(false);
    expect(fitsBubble('가\n\n나')).toBe(false);
  });
});

describe('petTellSchema', () => {
  it('lets only bubble-sized text through to the pet window', () => {
    expect(petTellSchema.safeParse('취합이 끝나면\n받을 수 있어요.').success).toBe(true);
    expect(petTellSchema.safeParse('가'.repeat(40)).success).toBe(false);
    expect(petTellSchema.safeParse(1).success).toBe(false);
  });
});
