import { describe, expect, it } from 'vitest';
import { initialSelection, spendMark } from './calendar';

describe('spendMark', () => {
  it('shows the amount of a day with usage and leaves other days empty', () => {
    expect(spendMark(12300)).toEqual({ text: '12,300', label: '12,300원 사용', corner: 'filled' });
    expect(spendMark(123000)).toMatchObject({ text: '12.3만', label: '123,000원 사용' });
    expect(spendMark(null)).toBeNull();
  });

  it('keeps a day whose payments cancel out to zero', () => {
    expect(spendMark(0)).toMatchObject({ text: '0', label: '0원 사용' });
  });
});

describe('initialSelection', () => {
  it('selects today in the current month', () => {
    expect(initialSelection('2026-12', [{ date: '2026-12-03' }], '2026-12-09')).toBe('2026-12-09');
  });

  it('selects the last day with usage in a past month, or nothing', () => {
    expect(initialSelection('2026-11', [{ date: '2026-11-02' }, { date: '2026-11-20' }], '2026-12-09')).toBe('2026-11-20');
    expect(initialSelection('2026-11', [], '2026-12-09')).toBeNull();
  });
});
