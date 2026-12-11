import { describe, expect, it } from 'vitest';
import { shouldCloseOnEscape, type EscapeContext } from './escape-close';

const base: EscapeContext = { key: 'Escape', defaultPrevented: false, isComposing: false, modalOpen: false };

describe('shouldCloseOnEscape', () => {
  it('closes the panel on a plain Escape', () => {
    expect(shouldCloseOnEscape(base)).toBe(true);
  });

  it('ignores other keys', () => {
    expect(shouldCloseOnEscape({ ...base, key: 'Enter' })).toBe(false);
  });

  it('leaves Escape to an inner layer that already handled it', () => {
    expect(shouldCloseOnEscape({ ...base, defaultPrevented: true })).toBe(false);
  });

  it('does not close while a Korean syllable is being composed', () => {
    expect(shouldCloseOnEscape({ ...base, isComposing: true })).toBe(false);
  });

  it('leaves Escape to an open modal dialog', () => {
    expect(shouldCloseOnEscape({ ...base, modalOpen: true })).toBe(false);
  });
});
