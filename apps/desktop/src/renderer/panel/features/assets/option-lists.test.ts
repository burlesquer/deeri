import { describe, expect, it } from 'vitest';
import {
  addOption,
  canRemoveOption,
  OPTION_DUPLICATE_MESSAGE,
  OPTION_EMPTY_MESSAGE,
  OPTION_FULL_MESSAGE,
  OPTION_LAST_MESSAGE,
  OPTION_TOO_LONG_MESSAGE,
  removeOption,
} from './option-lists';

const LIST = ['노트북', '모니터'] as const;

describe('addOption', () => {
  it('appends the trimmed label without touching the original list', () => {
    expect(addOption(LIST, '  태블릿 ')).toEqual({ ok: true, list: ['노트북', '모니터', '태블릿'] });
    expect(LIST).toEqual(['노트북', '모니터']);
  });

  it('refuses an empty, over-long or duplicate label', () => {
    expect(addOption(LIST, '   ')).toEqual({ ok: false, message: OPTION_EMPTY_MESSAGE });
    expect(addOption(LIST, 'x'.repeat(21))).toEqual({ ok: false, message: OPTION_TOO_LONG_MESSAGE });
    expect(addOption(LIST, ' 모니터')).toEqual({ ok: false, message: OPTION_DUPLICATE_MESSAGE });
  });

  it('accepts a label of exactly the maximum length', () => {
    expect(addOption(LIST, 'x'.repeat(20)).ok).toBe(true);
  });

  it('stops at thirty options', () => {
    const full = Array.from({ length: 30 }, (_value, index) => `항목${index}`);

    expect(addOption(full, '하나 더')).toEqual({ ok: false, message: OPTION_FULL_MESSAGE });
    expect(addOption(full.slice(1), '하나 더').ok).toBe(true);
  });
});

describe('removeOption', () => {
  it('removes the label and keeps the order of the rest', () => {
    expect(removeOption(['노트북', '모니터', '서버'], '모니터')).toEqual({ ok: true, list: ['노트북', '서버'] });
  });

  it('keeps at least one option', () => {
    expect(canRemoveOption(['노트북'])).toBe(false);
    expect(canRemoveOption(LIST)).toBe(true);
    expect(removeOption(['노트북'], '노트북')).toEqual({ ok: false, message: OPTION_LAST_MESSAGE });
  });
});
