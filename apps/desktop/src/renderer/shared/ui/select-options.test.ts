import { describe, expect, it } from 'vitest';
import { needsPlaceholder, shownSelectValue, toSelectOptions } from './select-options';

describe('toSelectOptions', () => {
  it('uses plain text as both the value and the label, and keeps the order', () => {
    expect(toSelectOptions(['노트북', '모니터'])).toEqual([
      { value: '노트북', label: '노트북' },
      { value: '모니터', label: '모니터' },
    ]);
  });

  it('keeps options that carry their own label', () => {
    expect(toSelectOptions([{ value: 'mine', label: '나 (바기)' }, '공용'])).toEqual([
      { value: 'mine', label: '나 (바기)' },
      { value: '공용', label: '공용' },
    ]);
  });
});

describe('placeholder', () => {
  const options = toSelectOptions(['노트북', '모니터']);

  it('is not needed while the value is one of the options', () => {
    expect(needsPlaceholder('모니터', options)).toBe(false);
    expect(shownSelectValue('모니터', options)).toBe('모니터');
  });

  it('appears for an empty value and for a value that left the list', () => {
    expect(needsPlaceholder('', options)).toBe(true);
    expect(needsPlaceholder('태블릿', options)).toBe(true);
    expect(shownSelectValue('태블릿', options)).toBe('');
  });

  it('appears when there are no options at all', () => {
    expect(needsPlaceholder('', [])).toBe(true);
  });
});
