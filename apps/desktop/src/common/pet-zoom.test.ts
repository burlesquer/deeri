import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PET_ZOOM,
  DEFAULT_PET_ZOOMS,
  normalizePetZoom,
  normalizePetZooms,
  PET_ZOOM_MAX,
  PET_ZOOM_MIN,
  petScaleOf,
  petZoomCommand,
  petZoomFactor,
  petZoomFromFactor,
  stepPetZoom,
  stepPetZooms,
  type ZoomKey,
} from './pet-zoom';

const key = (patch: Partial<ZoomKey>): ZoomKey => ({
  key: '',
  code: '',
  control: false,
  meta: false,
  alt: false,
  shift: false,
  ...patch,
});

describe('pet zoom steps', () => {
  it('starts at the largest size, which is the size the pet always had', () => {
    expect(DEFAULT_PET_ZOOM).toBe(PET_ZOOM_MAX);
    expect(petZoomFactor(PET_ZOOM_MAX)).toBe(1);
  });

  it('shrinks one step at a time down to half size', () => {
    expect(stepPetZoom(6, 'out')).toBe(5);
    expect(stepPetZoom(4, 'out')).toBe(3);
    expect(stepPetZoom(PET_ZOOM_MIN, 'out')).toBe(PET_ZOOM_MIN);
    expect(petZoomFactor(PET_ZOOM_MIN)).toBe(0.5);
  });

  it('grows back one step at a time but never past the original size', () => {
    expect(stepPetZoom(3, 'in')).toBe(4);
    expect(stepPetZoom(5, 'in')).toBe(6);
    expect(stepPetZoom(PET_ZOOM_MAX, 'in')).toBe(PET_ZOOM_MAX);
  });

  it('resets to the original size', () => {
    expect(stepPetZoom(3, 'reset')).toBe(PET_ZOOM_MAX);
  });

  it('keeps every step a whole number of screen pixels per sprite pixel', () => {
    for (let zoom = PET_ZOOM_MIN; zoom <= PET_ZOOM_MAX; zoom += 1) {
      expect(Number.isInteger(Math.round(petZoomFactor(zoom) * PET_ZOOM_MAX * 1000) / 1000)).toBe(true);
    }
  });
});

describe('normalizePetZoom', () => {
  it('accepts a stored step', () => {
    expect(normalizePetZoom(4)).toBe(4);
  });

  it('falls back to the original size for anything else', () => {
    expect(normalizePetZoom(undefined)).toBe(DEFAULT_PET_ZOOM);
    expect(normalizePetZoom('4')).toBe(DEFAULT_PET_ZOOM);
    expect(normalizePetZoom(4.5)).toBe(DEFAULT_PET_ZOOM);
    expect(normalizePetZoom(2)).toBe(DEFAULT_PET_ZOOM);
    expect(normalizePetZoom(7)).toBe(DEFAULT_PET_ZOOM);
  });
});

describe('character and menu sizes', () => {
  it('start at the original size for both', () => {
    expect(DEFAULT_PET_ZOOMS).toEqual({ character: PET_ZOOM_MAX, menu: PET_ZOOM_MAX });
  });

  it('change one part and leave the other alone', () => {
    const sizes = { character: 5, menu: 6 };

    expect(stepPetZooms(sizes, { part: 'character', action: 'out' })).toEqual({ character: 4, menu: 6 });
    expect(stepPetZooms(sizes, { part: 'menu', action: 'out' })).toEqual({ character: 5, menu: 5 });
    expect(stepPetZooms({ character: 3, menu: 4 }, { part: 'menu', action: 'reset' })).toEqual({ character: 3, menu: 6 });
    expect(stepPetZooms({ character: 3, menu: 4 }, { part: 'character', action: 'in' })).toEqual({ character: 4, menu: 4 });
  });

  it('do not change the sizes they were given', () => {
    const sizes = { character: 5, menu: 6 };
    stepPetZooms(sizes, { part: 'character', action: 'out' });

    expect(sizes).toEqual({ character: 5, menu: 6 });
  });

  it('read a pair of steps', () => {
    expect(normalizePetZooms({ character: 3, menu: 5 })).toEqual({ character: 3, menu: 5 });
  });

  it('fall back to the original size for a part that is not a step, or for anything that is not a pair', () => {
    expect(normalizePetZooms({ character: 3, menu: 9 })).toEqual({ character: 3, menu: PET_ZOOM_MAX });
    expect(normalizePetZooms({ menu: 4 })).toEqual({ character: PET_ZOOM_MAX, menu: 4 });
    for (const value of [null, undefined, 4, 'x', []]) expect(normalizePetZooms(value)).toEqual(DEFAULT_PET_ZOOMS);
  });

  it('give the scale of each part', () => {
    expect(petScaleOf({ character: 3, menu: 6 })).toEqual({ character: 0.5, menu: 1 });
    expect(petScaleOf(DEFAULT_PET_ZOOMS)).toEqual({ character: 1, menu: 1 });
  });
});

describe('petZoomFromFactor', () => {
  it('maps a browser zoom factor left over from an older version to the nearest step', () => {
    // Chromium의 한 단계 축소(레벨 -0.5)는 약 0.913배
    expect(petZoomFromFactor(0.913)).toBe(5);
    expect(petZoomFromFactor(0.694)).toBe(4);
    expect(petZoomFromFactor(0.25)).toBe(PET_ZOOM_MIN);
  });

  it('never goes past the original size', () => {
    expect(petZoomFromFactor(1.5)).toBe(PET_ZOOM_MAX);
    expect(petZoomFromFactor(Number.NaN)).toBe(PET_ZOOM_MAX);
  });
});

describe('petZoomCommand', () => {
  it('sizes the character with Ctrl and -, 0 or = on Windows', () => {
    expect(petZoomCommand(key({ key: '-', code: 'Minus', control: true }), 'win32')).toEqual({ part: 'character', action: 'out' });
    expect(petZoomCommand(key({ key: '0', code: 'Digit0', control: true }), 'win32')).toEqual({ part: 'character', action: 'reset' });
    expect(petZoomCommand(key({ key: '=', code: 'Equal', control: true }), 'win32')).toEqual({ part: 'character', action: 'in' });
  });

  it('sizes the menu when Alt is held too', () => {
    expect(petZoomCommand(key({ key: '-', code: 'Minus', control: true, alt: true }), 'win32')).toEqual({ part: 'menu', action: 'out' });
    expect(petZoomCommand(key({ key: '=', code: 'Equal', control: true, alt: true }), 'win32')).toEqual({ part: 'menu', action: 'in' });
    expect(petZoomCommand(key({ key: '0', code: 'Digit0', control: true, alt: true }), 'win32')).toEqual({ part: 'menu', action: 'reset' });
  });

  it('reads the key by its place on macOS, where Option makes it give another letter', () => {
    expect(petZoomCommand(key({ key: '–', code: 'Minus', meta: true, alt: true }), 'darwin')).toEqual({ part: 'menu', action: 'out' });
    expect(petZoomCommand(key({ key: '≠', code: 'Equal', meta: true, alt: true }), 'darwin')).toEqual({ part: 'menu', action: 'in' });
    expect(petZoomCommand(key({ key: 'º', code: 'Digit0', meta: true, alt: true }), 'darwin')).toEqual({ part: 'menu', action: 'reset' });
  });

  it('does nothing with Shift held: Ctrl/Cmd + Shift + = belongs to other apps', () => {
    expect(petZoomCommand(key({ key: '+', code: 'Equal', control: true, shift: true }), 'win32')).toBeNull();
    expect(petZoomCommand(key({ key: '_', code: 'Minus', control: true, shift: true }), 'win32')).toBeNull();
    expect(petZoomCommand(key({ key: ')', code: 'Digit0', control: true, shift: true }), 'win32')).toBeNull();
    expect(petZoomCommand(key({ key: '+', code: 'Equal', control: true, alt: true, shift: true }), 'win32')).toBeNull();
    expect(petZoomCommand(key({ key: '+', code: 'Equal', meta: true, shift: true }), 'darwin')).toBeNull();
  });

  it('trusts the place of the key over the letter it gives', () => {
    // 자판에 따라 0 자리의 키가 다른 글자를 낸다: 그래도 0은 0이다.
    expect(petZoomCommand(key({ key: '=', code: 'Digit0', control: true }), 'win32')).toEqual({ part: 'character', action: 'reset' });
  });

  it('falls back to the letter when the place of the key says nothing', () => {
    // '+'가 따로 있는 자판(독일어 등)은 그 키의 자리가 다르다.
    expect(petZoomCommand(key({ key: '+', code: 'BracketRight', control: true }), 'win32')).toEqual({ part: 'character', action: 'in' });
    expect(petZoomCommand(key({ key: '-', code: '', control: true }), 'win32')).toEqual({ part: 'character', action: 'out' });
    expect(petZoomCommand(key({ key: 'constructor', code: 'toString', control: true }), 'win32')).toBeNull();
  });

  it('reads the number pad', () => {
    expect(petZoomCommand(key({ key: '+', code: 'NumpadAdd', control: true }), 'win32')).toEqual({ part: 'character', action: 'in' });
    expect(petZoomCommand(key({ key: '-', code: 'NumpadSubtract', control: true }), 'win32')).toEqual({ part: 'character', action: 'out' });
    expect(petZoomCommand(key({ key: '0', code: 'Numpad0', control: true }), 'win32')).toEqual({ part: 'character', action: 'reset' });
    expect(petZoomCommand(key({ key: '-', code: 'NumpadSubtract', control: true, alt: true }), 'win32')).toEqual({ part: 'menu', action: 'out' });
  });

  it('uses Cmd on macOS, not Ctrl', () => {
    expect(petZoomCommand(key({ key: '-', code: 'Minus', meta: true }), 'darwin')).toEqual({ part: 'character', action: 'out' });
    expect(petZoomCommand(key({ key: '–', code: 'Minus', meta: true, alt: true }), 'darwin')).toEqual({ part: 'menu', action: 'out' });
    expect(petZoomCommand(key({ key: '-', code: 'Minus', control: true }), 'darwin')).toBeNull();
    expect(petZoomCommand(key({ key: '-', code: 'Minus', meta: true }), 'win32')).toBeNull();
  });

  it('ignores the keys without the modifier, with Alt alone, or with both modifiers', () => {
    expect(petZoomCommand(key({ key: '-', code: 'Minus' }), 'win32')).toBeNull();
    expect(petZoomCommand(key({ key: '_', code: 'Minus', shift: true }), 'win32')).toBeNull();
    expect(petZoomCommand(key({ key: '-', code: 'Minus', alt: true }), 'win32')).toBeNull();
    expect(petZoomCommand(key({ key: '-', code: 'Minus', control: true, meta: true }), 'win32')).toBeNull();
    expect(petZoomCommand(key({ key: 'r', code: 'KeyR', control: true }), 'win32')).toBeNull();
  });
});
