import { describe, expect, it } from 'vitest';
import { amountInputText, compactAmount, filledCells, formatWon, groupDigits, parseAmount, parseSignedAmount } from './money';

describe('formatWon', () => {
  it('groups thousands and appends 원', () => {
    expect(formatWon(0)).toBe('0원');
    expect(formatWon(999)).toBe('999원');
    expect(formatWon(1234)).toBe('1,234원');
    expect(formatWon(300000)).toBe('300,000원');
    expect(formatWon(100000000)).toBe('100,000,000원');
  });

  it('keeps the sign of a refund', () => {
    expect(formatWon(-12300)).toBe('-12,300원');
    expect(groupDigits(-5)).toBe('-5');
  });
});

describe('compactAmount', () => {
  it('shows amounts under 100,000 in full', () => {
    expect(compactAmount(0)).toBe('0');
    expect(compactAmount(8500)).toBe('8,500');
    expect(compactAmount(99999)).toBe('99,999');
  });

  it('abbreviates larger amounts to 만, rounding down', () => {
    expect(compactAmount(100000)).toBe('10만');
    expect(compactAmount(123456)).toBe('12.3만');
    expect(compactAmount(129999)).toBe('12.9만');
    expect(compactAmount(1500000)).toBe('150만');
  });
});

describe('parseAmount', () => {
  it('reads digits, ignoring commas, spaces and 원', () => {
    expect(parseAmount('0')).toBe(0);
    expect(parseAmount('12,300')).toBe(12300);
    expect(parseAmount(' 300,000원 ')).toBe(300000);
  });

  it('rejects empty, negative, fractional and non-numeric input', () => {
    for (const raw of ['', '   ', '-1', '1.5', '12a', '만원']) expect(parseAmount(raw)).toBeNull();
  });

  it('rejects amounts above the shared limit', () => {
    expect(parseAmount('100000000')).toBe(100000000);
    expect(parseAmount('100000001')).toBeNull();
  });
});

describe('parseSignedAmount', () => {
  it('reads what parseAmount reads', () => {
    expect(parseSignedAmount('0')).toBe(0);
    expect(parseSignedAmount(' 300,000원 ')).toBe(300000);
  });

  it('reads a leading minus sign as an overspent balance', () => {
    expect(parseSignedAmount('-12,300')).toBe(-12300);
    expect(parseSignedAmount(' -12300원')).toBe(-12300);
    expect(parseSignedAmount('−500')).toBe(-500);
    expect(parseSignedAmount('-0')).toBe(0);
  });

  it('rejects a lone or misplaced sign and non-numeric input', () => {
    for (const raw of ['', '-', '--1', '1-2', '12-', '+5', '-1.5', '-12a']) expect(parseSignedAmount(raw)).toBeNull();
  });

  it('uses the shared limit as the bound on both sides', () => {
    expect(parseSignedAmount('-100000000')).toBe(-100000000);
    expect(parseSignedAmount('-100000001')).toBeNull();
    expect(parseSignedAmount('100000001')).toBeNull();
  });

  it('round-trips the text the input starts from', () => {
    expect(parseSignedAmount(amountInputText(-12300))).toBe(-12300);
  });
});

describe('amountInputText', () => {
  it('leaves a missing amount blank and shows zero as entered', () => {
    expect(amountInputText(null)).toBe('');
    expect(amountInputText(0)).toBe('0');
    expect(amountInputText(45000)).toBe('45,000');
  });

  it('keeps the minus sign of an overspent balance', () => {
    expect(amountInputText(-12300)).toBe('-12,300');
  });
});

describe('filledCells', () => {
  it('maps a percentage onto the bar cells', () => {
    expect(filledCells(0, 20)).toBe(0);
    expect(filledCells(50, 20)).toBe(10);
    expect(filledCells(100, 20)).toBe(20);
  });

  it('shows at least one cell once anything is used, and never overflows', () => {
    expect(filledCells(1, 20)).toBe(1);
    expect(filledCells(140, 20)).toBe(20);
    expect(filledCells(-10, 20)).toBe(0);
  });
});
