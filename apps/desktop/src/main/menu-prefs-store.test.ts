import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_MENU_PREFS, type MenuPrefs } from '../common/menu-prefs';
import { createMenuPrefsStore, type MenuPrefsFileSystem } from './menu-prefs-store';

vi.mock('./log', () => ({ logError: vi.fn() }));

const FILE = '/userData/menu-prefs.json';
const PREFS: MenuPrefs = { order: ['team-menu', 'welfare'], hidden: ['asana'] };

function fakeFs(initial?: string, failWrite = false) {
  const files = new Map<string, string>(initial === undefined ? [] : [[FILE, initial]]);
  const fs: MenuPrefsFileSystem = {
    existsSync: (path) => files.has(path),
    readFileSync: (path) => {
      const data = files.get(path);
      if (data === undefined) throw new Error('ENOENT');
      return data;
    },
    writeFileSync: (path, data) => {
      if (failWrite) throw new Error('EACCES');
      files.set(path, data);
    },
    renameSync: (from, to) => {
      const data = files.get(from);
      if (data === undefined) throw new Error('ENOENT');
      files.delete(from);
      files.set(to, data);
    },
  };
  return { fs, files };
}

describe('createMenuPrefsStore', () => {
  it('returns the default when nothing was saved', () => {
    const store = createMenuPrefsStore(fakeFs().fs, FILE);
    expect(store.load('u1')).toEqual(DEFAULT_MENU_PREFS);
  });

  it('remembers prefs per account', () => {
    const { fs } = fakeFs();
    const store = createMenuPrefsStore(fs, FILE);
    expect(store.save('u1', PREFS)).toBe(true);
    expect(store.save('u2', { order: [], hidden: ['assets'] })).toBe(true);

    const reopened = createMenuPrefsStore(fs, FILE);
    expect(reopened.load('u1')).toEqual(PREFS);
    expect(reopened.load('u2')).toEqual({ order: [], hidden: ['assets'] });
    expect(reopened.load('u3')).toEqual(DEFAULT_MENU_PREFS);
  });

  it('falls back to the default when the file is broken or has the wrong shape', () => {
    expect(createMenuPrefsStore(fakeFs('{not json').fs, FILE).load('u1')).toEqual(DEFAULT_MENU_PREFS);
    expect(createMenuPrefsStore(fakeFs('{"u1":{"order":"x"}}').fs, FILE).load('u1')).toEqual(DEFAULT_MENU_PREFS);
  });

  it('drops only the broken account and keeps the others, also after the next save', () => {
    const { fs } = fakeFs(JSON.stringify({ u1: { order: 'x' }, u2: PREFS }));
    const store = createMenuPrefsStore(fs, FILE);
    expect(store.load('u1')).toEqual(DEFAULT_MENU_PREFS);
    expect(store.load('u2')).toEqual(PREFS);

    store.save('u3', PREFS);
    expect(store.load('u2')).toEqual(PREFS);
  });

  it('treats names every object has as accounts nobody saved', () => {
    const store = createMenuPrefsStore(fakeFs('{}').fs, FILE);
    expect(store.load('constructor')).toEqual(DEFAULT_MENU_PREFS);
    expect(store.load('__proto__')).toEqual(DEFAULT_MENU_PREFS);
  });

  it('writes beside the file and swaps it in, leaving no temporary file', () => {
    const { fs, files } = fakeFs();
    createMenuPrefsStore(fs, FILE).save('u1', PREFS);
    expect([...files.keys()]).toEqual([FILE]);
  });

  it('keeps the old file when the write fails', () => {
    const before = JSON.stringify({ u1: PREFS });
    const { fs, files } = fakeFs(before, true);
    expect(createMenuPrefsStore(fs, FILE).save('u1', { order: [], hidden: [] })).toBe(false);
    expect(files.get(FILE)).toBe(before);
  });

  it('refuses prefs that are not chip ids', () => {
    const { fs, files } = fakeFs();
    const store = createMenuPrefsStore(fs, FILE);
    expect(store.save('u1', { order: ['../x'], hidden: [] })).toBe(false);
    expect(files.has(FILE)).toBe(false);
  });

  it('reports a failed write', () => {
    const store = createMenuPrefsStore(fakeFs(undefined, true).fs, FILE);
    expect(store.save('u1', PREFS)).toBe(false);
  });

  it('forgets one account and keeps the others', () => {
    const { fs } = fakeFs();
    const store = createMenuPrefsStore(fs, FILE);
    store.save('u1', PREFS);
    store.save('u2', PREFS);
    store.forget('u1');
    expect(store.load('u1')).toEqual(DEFAULT_MENU_PREFS);
    expect(store.load('u2')).toEqual(PREFS);
  });

  it('stops taking new accounts at the limit but still updates known ones', () => {
    const full = Object.fromEntries(Array.from({ length: 200 }, (_, index) => [`u${index}`, DEFAULT_MENU_PREFS]));
    const store = createMenuPrefsStore(fakeFs(JSON.stringify(full)).fs, FILE);
    expect(store.save('new', PREFS)).toBe(false);
    expect(store.save('u0', PREFS)).toBe(true);
    expect(store.load('u0')).toEqual(PREFS);
  });
});
