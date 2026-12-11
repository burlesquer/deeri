import { describe, expect, it } from 'vitest';
import {
  buildLabelMap,
  findKeyForChar,
  findKeyLoosely,
  findShiftedKey,
  getAriaLabels,
  isClickOk,
  requiredMode,
  SHIFT_NUM_MAP,
  type TransKeyKey,
} from '../src/drivers/wooricard/transkeyLabels.js';

const key = (label: string, index: number): TransKeyKey => ({ label, index, x: index * 10, y: 5 });

describe('getAriaLabels', () => {
  it('uses the letter itself for lowercase letters and digits', () => {
    expect(getAriaLabels('a')).toEqual(['a']);
    expect(getAriaLabels('7')).toEqual(['7']);
  });

  it('offers the shifted keypad labels for uppercase letters', () => {
    expect(getAriaLabels('D')).toEqual(['d', '대문자d', '대문자D', 'D']);
  });

  it('maps special characters to their Korean keypad labels', () => {
    expect(getAriaLabels('!')).toEqual(['느낌표', '!']);
    expect(getAriaLabels('@')[0]).toBe('골뱅이');
    expect(getAriaLabels('\\')).toEqual(['역슬래시', '\\']);
    expect(getAriaLabels("'")[0]).toBe('작은따옴표');
    expect(getAriaLabels(' ')[0]).toBe('스페이스바');
  });

  it('falls back to the character for anything unmapped', () => {
    expect(getAriaLabels('€')).toEqual(['€']);
    expect(getAriaLabels('가')).toEqual(['가']);
  });
});

describe('requiredMode', () => {
  it('needs upper for capitals, lower for lowercase and digits, nothing for specials', () => {
    expect(requiredMode('Q')).toBe('upper');
    expect(requiredMode('q')).toBe('lower');
    expect(requiredMode('5')).toBe('lower');
    expect(requiredMode('!')).toBe('any');
  });
});

describe('SHIFT_NUM_MAP', () => {
  it('maps the number-row symbols to their digit', () => {
    expect(SHIFT_NUM_MAP['!']).toBe('1');
    expect(SHIFT_NUM_MAP[')']).toBe('0');
    expect(SHIFT_NUM_MAP['-']).toBeUndefined();
  });
});

describe('buildLabelMap / findKeyForChar', () => {
  const keys = [key('a', 0), key('빈칸', 1), key('', 2), key('느낌표', 3), key('대문자Q', 4), key('7', 5), key('X', 6)];

  it('indexes keys by lowercased label and skips blanks', () => {
    const map = buildLabelMap(keys);
    expect(map.get('a')?.index).toBe(0);
    expect(map.get('대문자q')?.index).toBe(4);
    expect(map.has('빈칸')).toBe(false);
    expect(map.has('')).toBe(false);
  });

  it('finds keys through the label candidates', () => {
    expect(findKeyForChar(keys, 'a')?.index).toBe(0);
    expect(findKeyForChar(keys, '!')?.index).toBe(3);
    expect(findKeyForChar(keys, 'Q')?.index).toBe(4);
    expect(findKeyForChar(keys, '7')?.index).toBe(5);
    expect(findKeyForChar(keys, 'x')?.index).toBe(6);
  });

  it('returns null for a character that is not on the current layout', () => {
    expect(findKeyForChar(keys, '@')).toBeNull();
    expect(findKeyForChar(keys, 'b')).toBeNull();
  });

  it('finds by partial label only in the loose lookup', () => {
    const special = [key('특수문자 골뱅이', 9)];
    expect(findKeyForChar(special, '@')).toBeNull();
    expect(findKeyLoosely(special, '@')?.index).toBe(9);
  });
});

describe('findShiftedKey', () => {
  it('prefers the target symbol on the shifted layout', () => {
    const before = [key('1', 0), key('2', 1)];
    const shifted = [key('느낌표', 7), key('골뱅이', 8)];
    expect(findShiftedKey(before, shifted, '1', '!')?.index).toBe(7);
  });

  it('falls back to the base digit when the symbol has no label', () => {
    const shifted = [key('1', 4), key('2', 5)];
    expect(findShiftedKey([], shifted, '2', '@')?.index).toBe(5);
  });

  it('uses the fresh position when a label exists on both layouts', () => {
    const before = [key('1', 0)];
    const shifted = [key('1', 9)];
    expect(findShiftedKey(before, shifted, '1', '!')?.index).toBe(9);
  });

  it('returns null when neither symbol nor digit is present', () => {
    expect(findShiftedKey([], [key('a', 1)], '1', '!')).toBeNull();
  });
});

describe('isClickOk', () => {
  it('accepts only results that start with ok', () => {
    expect(isClickOk('ok:clicked-btn-3')).toBe(true);
    expect(isClickOk('not-found-3')).toBe(false);
    expect(isClickOk(undefined)).toBe(false);
    expect(isClickOk(null)).toBe(false);
  });
});
