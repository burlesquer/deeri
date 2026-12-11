import { describe, expect, it } from 'vitest';
import { closeDecision, isDirty, shouldFormTakeEscape } from './discard-guard';

describe('closeDecision', () => {
  it('closes at once when nothing was typed', () => {
    expect(closeDecision({ dirty: false, busy: false })).toBe('close');
  });

  it('asks first when there is unsaved input', () => {
    expect(closeDecision({ dirty: true, busy: false })).toBe('confirm');
  });

  it('ignores the attempt while a request is running', () => {
    expect(closeDecision({ dirty: true, busy: true })).toBe('ignore');
    expect(closeDecision({ dirty: false, busy: true })).toBe('ignore');
  });
});

describe('isDirty', () => {
  it('is false for equal values', () => {
    expect(isDirty({ title: '', tags: ['a'] }, { title: '', tags: ['a'] })).toBe(false);
  });

  it('is true when a field or a list changed', () => {
    expect(isDirty({ title: '' }, { title: 'x' })).toBe(true);
    expect(isDirty({ tags: ['a'] }, { tags: ['a', 'b'] })).toBe(true);
  });
});

describe('shouldFormTakeEscape', () => {
  const base = { key: 'Escape', defaultPrevented: false, isComposing: false, modalOpen: false };

  it('takes a plain Escape', () => {
    expect(shouldFormTakeEscape(base)).toBe(true);
  });

  it('leaves other keys alone', () => {
    expect(shouldFormTakeEscape({ ...base, key: 'Enter' })).toBe(false);
  });

  it('leaves Escape to an inner form, an IME composition or an open dialog', () => {
    expect(shouldFormTakeEscape({ ...base, defaultPrevented: true })).toBe(false);
    expect(shouldFormTakeEscape({ ...base, isComposing: true })).toBe(false);
    expect(shouldFormTakeEscape({ ...base, modalOpen: true })).toBe(false);
  });
});
