import { describe, expect, it } from 'vitest';
import { msUntilKstMidnight } from './midnight';

describe('msUntilKstMidnight', () => {
  it('counts to the next midnight in Korea, a few seconds past', () => {
    // 한국 23:59:00 = UTC 14:59:00
    expect(msUntilKstMidnight(Date.parse('2026-12-22T14:59:00.000Z'))).toBe(65_000);
    // 한국 00:00:00 정각이면 꼬박 하루 뒤
    expect(msUntilKstMidnight(Date.parse('2026-12-22T15:00:00.000Z'))).toBe(24 * 60 * 60 * 1000 + 5_000);
  });
});
