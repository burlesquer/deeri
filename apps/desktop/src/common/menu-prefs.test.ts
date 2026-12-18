import { describe, expect, it } from 'vitest';
import {
  arrangeMenu,
  DEFAULT_MENU_PREFS,
  isDefaultMenu,
  menuPrefsSchema,
  moveMenu,
  orderMenu,
  setMenuHidden,
  type MenuPrefs,
} from './menu-prefs';

const ITEMS = [{ id: 'welfare' }, { id: 'asana' }, { id: 'assets' }, { id: 'team-menu' }];
const ids = (items: readonly { id: string }[]): string[] => items.map((entry) => entry.id);

describe('orderMenu', () => {
  it('keeps the default order when nothing is saved', () => {
    expect(ids(orderMenu(ITEMS, DEFAULT_MENU_PREFS))).toEqual(['welfare', 'asana', 'assets', 'team-menu']);
  });

  it('follows the saved order', () => {
    const prefs: MenuPrefs = { order: ['team-menu', 'welfare', 'assets', 'asana'], hidden: [] };
    expect(ids(orderMenu(ITEMS, prefs))).toEqual(['team-menu', 'welfare', 'assets', 'asana']);
  });

  it('puts chips the saved order does not know under the one before them by default, and ignores ids that no longer exist', () => {
    const prefs: MenuPrefs = { order: ['assets', 'gone', 'welfare'], hidden: [] };
    expect(ids(orderMenu(ITEMS, prefs))).toEqual(['assets', 'team-menu', 'welfare', 'asana']);
  });

  it('keeps several new chips in a row in their default order, and a new first chip on top', () => {
    expect(ids(orderMenu(ITEMS, { order: ['team-menu', 'welfare'], hidden: [] }))).toEqual(['team-menu', 'welfare', 'asana', 'assets']);
    expect(ids(orderMenu(ITEMS, { order: ['team-menu', 'assets'], hidden: [] }))).toEqual(['welfare', 'asana', 'team-menu', 'assets']);
  });
});

describe('arrangeMenu', () => {
  it('drops hidden chips', () => {
    const prefs: MenuPrefs = { order: [], hidden: ['asana', 'assets'] };
    expect(ids(arrangeMenu(ITEMS, prefs))).toEqual(['welfare', 'team-menu']);
  });

  it('keeps the saved order of the chips that are left', () => {
    const prefs: MenuPrefs = { order: ['assets', 'team-menu', 'asana', 'welfare'], hidden: ['assets', 'asana'] };
    expect(ids(arrangeMenu(ITEMS, prefs))).toEqual(['team-menu', 'welfare']);
  });

  it('can hide every chip', () => {
    const prefs: MenuPrefs = { order: [], hidden: ids(ITEMS) };
    expect(arrangeMenu(ITEMS, prefs)).toEqual([]);
  });
});

describe('moveMenu', () => {
  it('moves a chip one step up or down and writes the whole order', () => {
    expect(moveMenu(ITEMS, DEFAULT_MENU_PREFS, 'assets', -1).order).toEqual(['welfare', 'assets', 'asana', 'team-menu']);
    expect(moveMenu(ITEMS, DEFAULT_MENU_PREFS, 'welfare', 1).order).toEqual(['asana', 'welfare', 'assets', 'team-menu']);
  });

  it('stays put at either end and for an unknown chip', () => {
    const order = ids(ITEMS);
    expect(moveMenu(ITEMS, DEFAULT_MENU_PREFS, 'welfare', -1).order).toEqual(order);
    expect(moveMenu(ITEMS, DEFAULT_MENU_PREFS, 'team-menu', 1).order).toEqual(order);
    expect(moveMenu(ITEMS, DEFAULT_MENU_PREFS, 'gone', 1).order).toEqual(order);
  });

  it('keeps hidden chips hidden and does not change the given prefs', () => {
    const prefs: MenuPrefs = { order: [], hidden: ['asana'] };
    const moved = moveMenu(ITEMS, prefs, 'asana', 1);
    expect(moved).toEqual({ order: ['welfare', 'assets', 'asana', 'team-menu'], hidden: ['asana'] });
    expect(prefs).toEqual({ order: [], hidden: ['asana'] });
  });
});

describe('setMenuHidden', () => {
  it('hides and shows a chip', () => {
    const hidden = setMenuHidden(ITEMS, DEFAULT_MENU_PREFS, 'asana', true);
    expect(hidden.hidden).toEqual(['asana']);
    expect(setMenuHidden(ITEMS, hidden, 'asana', false).hidden).toEqual([]);
  });

  it('does not list a chip twice and forgets chips that no longer exist', () => {
    const prefs: MenuPrefs = { order: [], hidden: ['asana', 'gone'] };
    expect(setMenuHidden(ITEMS, prefs, 'asana', true).hidden).toEqual(['asana']);
    expect(setMenuHidden(ITEMS, prefs, 'gone', true).hidden).toEqual(['asana']);
  });
});

describe('isDefaultMenu', () => {
  it('is true for untouched prefs and for a saved copy of the default order', () => {
    expect(isDefaultMenu(ITEMS, DEFAULT_MENU_PREFS)).toBe(true);
    expect(isDefaultMenu(ITEMS, { order: ids(ITEMS), hidden: [] })).toBe(true);
  });

  it('is false once a chip is hidden or moved', () => {
    expect(isDefaultMenu(ITEMS, setMenuHidden(ITEMS, DEFAULT_MENU_PREFS, 'asana', true))).toBe(false);
    expect(isDefaultMenu(ITEMS, moveMenu(ITEMS, DEFAULT_MENU_PREFS, 'asana', 1))).toBe(false);
  });
});

describe('menuPrefsSchema', () => {
  it('accepts chip ids', () => {
    expect(menuPrefsSchema.safeParse({ order: ['team-menu', 'welfare'], hidden: ['asana'] }).success).toBe(true);
  });

  it('rejects anything that is not a short list of chip ids', () => {
    expect(menuPrefsSchema.safeParse({ order: ['../x'], hidden: [] }).success).toBe(false);
    expect(menuPrefsSchema.safeParse({ order: [], hidden: ['a'.repeat(41)] }).success).toBe(false);
    expect(menuPrefsSchema.safeParse({ order: Array.from({ length: 33 }, () => 'a'), hidden: [] }).success).toBe(false);
    expect(menuPrefsSchema.safeParse({ order: [] }).success).toBe(false);
  });
});
