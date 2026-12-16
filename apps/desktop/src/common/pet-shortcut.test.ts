import { describe, expect, it } from 'vitest';
import { petShortcutPart, type PetKey } from './pet-shortcut';

const key = (patch: Partial<PetKey>): PetKey => ({
  key: '',
  code: '',
  control: false,
  meta: false,
  alt: false,
  shift: false,
  ...patch,
});

describe('petShortcutPart', () => {
  it('means the character with Ctrl everywhere but macOS', () => {
    expect(petShortcutPart(key({ control: true }), 'win32')).toBe('character');
    expect(petShortcutPart(key({ control: true }), 'linux')).toBe('character');
    expect(petShortcutPart(key({ meta: true }), 'win32')).toBeNull();
  });

  it('means the character with Cmd on macOS', () => {
    expect(petShortcutPart(key({ meta: true }), 'darwin')).toBe('character');
    expect(petShortcutPart(key({ control: true }), 'darwin')).toBeNull();
  });

  it('means the menu when Alt (Option) is held too', () => {
    expect(petShortcutPart(key({ control: true, alt: true }), 'win32')).toBe('menu');
    expect(petShortcutPart(key({ meta: true, alt: true }), 'darwin')).toBe('menu');
  });

  it('refuses Shift: no pet shortcut uses it', () => {
    expect(petShortcutPart(key({ control: true, shift: true }), 'win32')).toBeNull();
    expect(petShortcutPart(key({ control: true, alt: true, shift: true }), 'win32')).toBeNull();
    expect(petShortcutPart(key({ meta: true, shift: true }), 'darwin')).toBeNull();
    expect(petShortcutPart(key({ meta: true, alt: true, shift: true }), 'darwin')).toBeNull();
  });

  it('refuses no modifier, Alt alone, or both modifiers', () => {
    expect(petShortcutPart(key({}), 'win32')).toBeNull();
    expect(petShortcutPart(key({ alt: true }), 'win32')).toBeNull();
    expect(petShortcutPart(key({ control: true, meta: true }), 'win32')).toBeNull();
    expect(petShortcutPart(key({ control: true, meta: true }), 'darwin')).toBeNull();
    expect(petShortcutPart(key({ control: true, meta: true, alt: true }), 'darwin')).toBeNull();
  });
});
