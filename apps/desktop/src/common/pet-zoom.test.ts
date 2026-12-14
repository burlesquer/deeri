import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PET_ZOOM,
  normalizePetZoom,
  PET_ZOOM_MAX,
  PET_ZOOM_MIN,
  petZoomAction,
  petZoomFactor,
  petZoomFromFactor,
  stepPetZoom,
  type ZoomKey,
} from './pet-zoom';

const key = (patch: Partial<ZoomKey>): ZoomKey => ({ key: '', code: '', control: false, meta: false, alt: false, ...patch });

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

describe('petZoomAction', () => {
  it('reads Ctrl with -, 0 and + on Windows', () => {
    expect(petZoomAction(key({ key: '-', code: 'Minus', control: true }), 'win32')).toBe('out');
    expect(petZoomAction(key({ key: '0', code: 'Digit0', control: true }), 'win32')).toBe('reset');
    expect(petZoomAction(key({ key: '+', code: 'Equal', control: true }), 'win32')).toBe('in');
  });

  it('grows on the = key without Shift, which is where + sits', () => {
    expect(petZoomAction(key({ key: '=', code: 'Equal', control: true }), 'win32')).toBe('in');
  });

  it('reads the number pad', () => {
    expect(petZoomAction(key({ key: '+', code: 'NumpadAdd', control: true }), 'win32')).toBe('in');
    expect(petZoomAction(key({ key: '-', code: 'NumpadSubtract', control: true }), 'win32')).toBe('out');
    expect(petZoomAction(key({ key: '0', code: 'Numpad0', control: true }), 'win32')).toBe('reset');
  });

  it('uses Cmd on macOS, not Ctrl', () => {
    expect(petZoomAction(key({ key: '-', code: 'Minus', meta: true }), 'darwin')).toBe('out');
    expect(petZoomAction(key({ key: '-', code: 'Minus', control: true }), 'darwin')).toBeNull();
    expect(petZoomAction(key({ key: '-', code: 'Minus', meta: true }), 'win32')).toBeNull();
  });

  it('ignores the keys without the modifier, with Alt, or with both modifiers', () => {
    expect(petZoomAction(key({ key: '-', code: 'Minus' }), 'win32')).toBeNull();
    expect(petZoomAction(key({ key: '-', code: 'Minus', control: true, alt: true }), 'win32')).toBeNull();
    expect(petZoomAction(key({ key: '-', code: 'Minus', control: true, meta: true }), 'win32')).toBeNull();
    expect(petZoomAction(key({ key: 'r', code: 'KeyR', control: true }), 'win32')).toBeNull();
  });
});
