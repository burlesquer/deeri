import { describe, expect, it } from 'vitest';
import { fitsBubble } from '../../common/pet-bubble';
import { attendeesFullWhy, welfareBlockedWhy, WHY } from './why';

const all = [...Object.values(WHY), welfareBlockedWhy(12), attendeesFullWhy(30)];

describe('꺼진 버튼의 까닭', () => {
  it.each(all)('말풍선에 들어간다: %s', (text) => {
    expect(fitsBubble(text)).toBe(true);
  });

  it.each(all)('해요체로 끝난다: %s', (text) => {
    expect(text).toMatch(/요\.$/);
    expect(text).not.toMatch(/니다/);
  });
});
