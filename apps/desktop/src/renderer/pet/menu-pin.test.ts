import { describe, expect, it } from 'vitest';
import { pinnedMenuLevel, shouldOpenPinnedMenu } from './menu-pin';

describe('pinnedMenuLevel', () => {
  it('reads a level the menu knows', () => {
    for (const level of ['main', 'welfare', 'asana', 'mailplug', 'assets', 'parking', 'team'] as const) {
      expect(pinnedMenuLevel(level)).toBe(level);
    }
  });

  it('starts at the first menu when no level was kept or the name is unknown', () => {
    expect(pinnedMenuLevel(null)).toBe('main');
    expect(pinnedMenuLevel('')).toBe('main');
    expect(pinnedMenuLevel('gone')).toBe('main');
  });

  it('does not take names that only look like a level', () => {
    expect(pinnedMenuLevel('constructor')).toBe('main');
    expect(pinnedMenuLevel('toString')).toBe('main');
  });
});

describe('shouldOpenPinnedMenu', () => {
  it('opens a pinned menu that is closed while the pet is awake', () => {
    expect(shouldOpenPinnedMenu({ pinned: true, awake: true, open: false })).toBe(true);
  });

  it('leaves an open menu, a sleeping pet, and a menu that is not pinned alone', () => {
    expect(shouldOpenPinnedMenu({ pinned: true, awake: true, open: true })).toBe(false);
    expect(shouldOpenPinnedMenu({ pinned: true, awake: false, open: false })).toBe(false);
    expect(shouldOpenPinnedMenu({ pinned: false, awake: true, open: false })).toBe(false);
  });
});
