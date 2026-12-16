import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PET_PINS,
  PET_MENU_LEVEL_MAX_LENGTH,
  isPetUnpinKey,
  normalizePetPins,
  petPinPart,
  petPinsAfterKey,
  samePetPins,
  togglePetPin,
  withMenuLevel,
  type PetPins,
} from './pet-pin';
import type { PetKey } from './pet-shortcut';

const key = (patch: Partial<PetKey>): PetKey => ({
  key: '',
  code: '',
  control: false,
  meta: false,
  alt: false,
  shift: false,
  ...patch,
});

const pins = (patch: Partial<PetPins>): PetPins => ({ ...DEFAULT_PET_PINS, ...patch });

describe('petPinPart', () => {
  it('pins the character with Ctrl + L on Windows', () => {
    expect(petPinPart(key({ key: 'l', code: 'KeyL', control: true }), 'win32')).toBe('character');
  });

  it('pins the menu when Alt (Option) is held too', () => {
    expect(petPinPart(key({ key: 'l', code: 'KeyL', control: true, alt: true }), 'win32')).toBe('menu');
    // 맥에서 Option + L 은 다른 글자('¬')를 낸다: 키의 자리로 읽는다.
    expect(petPinPart(key({ key: '¬', code: 'KeyL', meta: true, alt: true }), 'darwin')).toBe('menu');
  });

  it('uses Cmd on macOS, not Ctrl', () => {
    expect(petPinPart(key({ key: 'l', code: 'KeyL', meta: true }), 'darwin')).toBe('character');
    expect(petPinPart(key({ key: 'l', code: 'KeyL', control: true }), 'darwin')).toBeNull();
    expect(petPinPart(key({ key: 'l', code: 'KeyL', meta: true }), 'win32')).toBeNull();
  });

  it('reads the key by its place while typing Korean, where it gives another letter', () => {
    expect(petPinPart(key({ key: 'ㅣ', code: 'KeyL', control: true }), 'win32')).toBe('character');
    expect(petPinPart(key({ key: 'ㅣ', code: 'KeyL', control: true, alt: true }), 'win32')).toBe('menu');
  });

  it('reads the letter when the place of the key is not given', () => {
    expect(petPinPart(key({ key: 'l', code: '', control: true }), 'win32')).toBe('character');
  });

  it('ignores L without the modifier, with Shift, and other keys', () => {
    expect(petPinPart(key({ key: 'l', code: 'KeyL' }), 'win32')).toBeNull();
    expect(petPinPart(key({ key: 'l', code: 'KeyL', alt: true }), 'win32')).toBeNull();
    expect(petPinPart(key({ key: 'L', code: 'KeyL', control: true, shift: true }), 'win32')).toBeNull();
    expect(petPinPart(key({ key: 'L', code: 'KeyL', control: true, alt: true, shift: true }), 'win32')).toBeNull();
    expect(petPinPart(key({ key: 'k', code: 'KeyK', control: true }), 'win32')).toBeNull();
    expect(petPinPart(key({ key: '-', code: 'Minus', control: true }), 'win32')).toBeNull();
  });
});

describe('isPetUnpinKey', () => {
  it('is Ctrl + U on Windows and Cmd + U on macOS', () => {
    expect(isPetUnpinKey(key({ key: 'u', code: 'KeyU', control: true }), 'win32')).toBe(true);
    expect(isPetUnpinKey(key({ key: 'u', code: 'KeyU', meta: true }), 'darwin')).toBe(true);
    expect(isPetUnpinKey(key({ key: 'u', code: 'KeyU', control: true }), 'darwin')).toBe(false);
    expect(isPetUnpinKey(key({ key: 'u', code: 'KeyU', meta: true }), 'win32')).toBe(false);
  });

  it('reads the key by its place while typing Korean, and the letter when the place is not given', () => {
    expect(isPetUnpinKey(key({ key: 'ㅕ', code: 'KeyU', control: true }), 'win32')).toBe(true);
    expect(isPetUnpinKey(key({ key: 'U', code: '', control: true }), 'win32')).toBe(true);
  });

  it('ignores U without the modifier, with Alt or Shift, and other keys', () => {
    expect(isPetUnpinKey(key({ key: 'u', code: 'KeyU' }), 'win32')).toBe(false);
    expect(isPetUnpinKey(key({ key: 'u', code: 'KeyU', control: true, alt: true }), 'win32')).toBe(false);
    expect(isPetUnpinKey(key({ key: 'U', code: 'KeyU', control: true, shift: true }), 'win32')).toBe(false);
    expect(isPetUnpinKey(key({ key: 'l', code: 'KeyL', control: true }), 'win32')).toBe(false);
  });
});

describe('petPinsAfterKey', () => {
  const both = pins({ character: true, menu: true, menuLevel: 'team' });

  it('toggles one pin with L, and the menu with Alt held too', () => {
    expect(petPinsAfterKey(pins({}), key({ key: 'l', code: 'KeyL', control: true }), 'win32')).toEqual(pins({ character: true }));
    expect(petPinsAfterKey(both, key({ key: 'l', code: 'KeyL', control: true, alt: true }), 'win32')).toEqual(pins({ character: true }));
  });

  it('lets go of everything with U', () => {
    expect(petPinsAfterKey(both, key({ key: 'u', code: 'KeyU', control: true }), 'win32')).toEqual(DEFAULT_PET_PINS);
    expect(petPinsAfterKey(pins({ menu: true }), key({ key: 'u', code: 'KeyU', meta: true }), 'darwin')).toEqual(DEFAULT_PET_PINS);
  });

  it('still answers with nothing pinned when nothing was pinned: the key is taken either way', () => {
    expect(petPinsAfterKey(pins({}), key({ key: 'u', code: 'KeyU', control: true }), 'win32')).toEqual(DEFAULT_PET_PINS);
  });

  it('is null for keys that are not about pins', () => {
    expect(petPinsAfterKey(both, key({ key: '-', code: 'Minus', control: true }), 'win32')).toBeNull();
    expect(petPinsAfterKey(both, key({ key: 'u', code: 'KeyU' }), 'win32')).toBeNull();
    expect(petPinsAfterKey(both, key({ key: 'u', code: 'KeyU', control: true, alt: true }), 'win32')).toBeNull();
  });
});

describe('togglePetPin', () => {
  it('pins and lets go of the character without touching the menu', () => {
    const start = pins({ menu: true, menuLevel: 'team' });
    const pinned = togglePetPin(start, 'character');
    expect(pinned).toEqual({ character: true, menu: true, menuLevel: 'team' });
    expect(togglePetPin(pinned, 'character')).toEqual(start);
  });

  it('pins the menu without a level yet: the pet window tells which one it shows', () => {
    expect(togglePetPin(pins({ character: true }), 'menu')).toEqual({ character: true, menu: true, menuLevel: null });
  });

  it('forgets the level when the menu is let go', () => {
    expect(togglePetPin(pins({ menu: true, menuLevel: 'team' }), 'menu')).toEqual(DEFAULT_PET_PINS);
  });

  it('does not change what it was given', () => {
    const start = pins({});
    togglePetPin(start, 'menu');
    expect(start).toEqual(DEFAULT_PET_PINS);
  });
});

describe('withMenuLevel', () => {
  it('remembers the level the pinned menu shows', () => {
    expect(withMenuLevel(pins({ menu: true }), 'asana')).toEqual({ character: false, menu: true, menuLevel: 'asana' });
  });

  it('gives back the same pins when nothing changes', () => {
    const pinned = pins({ menu: true, menuLevel: 'asana' });
    expect(withMenuLevel(pinned, 'asana')).toBe(pinned);
  });

  it('remembers nothing while the menu is not pinned', () => {
    const loose = pins({ character: true });
    expect(withMenuLevel(loose, 'asana')).toBe(loose);
  });

  it('ignores a name that is empty or too long', () => {
    const pinned = pins({ menu: true, menuLevel: 'asana' });
    expect(withMenuLevel(pinned, '')).toBe(pinned);
    expect(withMenuLevel(pinned, 'x'.repeat(PET_MENU_LEVEL_MAX_LENGTH + 1))).toBe(pinned);
  });
});

describe('samePetPins', () => {
  it('compares every part', () => {
    expect(samePetPins(pins({ menu: true, menuLevel: 'team' }), pins({ menu: true, menuLevel: 'team' }))).toBe(true);
    expect(samePetPins(pins({}), pins({ character: true }))).toBe(false);
    expect(samePetPins(pins({}), pins({ menu: true }))).toBe(false);
    expect(samePetPins(pins({ menu: true, menuLevel: 'team' }), pins({ menu: true, menuLevel: 'main' }))).toBe(false);
  });
});

describe('normalizePetPins', () => {
  it('reads pins it was given', () => {
    expect(normalizePetPins({ character: true, menu: true, menuLevel: 'team' })).toEqual({
      character: true,
      menu: true,
      menuLevel: 'team',
    });
  });

  it('is pinned only for true', () => {
    for (const value of [false, null, undefined, 1, 'true', {}, [], 'pins']) {
      expect(normalizePetPins(value)).toEqual(DEFAULT_PET_PINS);
    }
    expect(normalizePetPins({ character: 'yes', menu: 1 })).toEqual(DEFAULT_PET_PINS);
  });

  it('keeps a level only for a pinned menu, and only a sensible name', () => {
    expect(normalizePetPins({ character: true, menu: false, menuLevel: 'team' }).menuLevel).toBeNull();
    expect(normalizePetPins({ menu: true, menuLevel: 7 }).menuLevel).toBeNull();
    expect(normalizePetPins({ menu: true, menuLevel: '' }).menuLevel).toBeNull();
    expect(normalizePetPins({ menu: true, menuLevel: 'x'.repeat(PET_MENU_LEVEL_MAX_LENGTH + 1) }).menuLevel).toBeNull();
  });
});
