import { describe, expect, it, vi } from 'vitest';
import { createHolidayStore, type HolidayFileSystem } from './store';

vi.mock('../log', () => ({ logError: vi.fn() }));

const FILE = '/userData/holidays.json';
const DAYS = [
  { date: '2026-01-01', name: '1월1일' },
  { date: '2026-12-25', name: '기독탄신일' },
];

function fakeFs(initial?: string, failWrite = false) {
  const files = new Map<string, string>(initial === undefined ? [] : [[FILE, initial]]);
  const fs: HolidayFileSystem = {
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

describe('createHolidayStore', () => {
  it('has nothing for a year that was never fetched', () => {
    expect(createHolidayStore(fakeFs().fs, FILE).load(2026)).toBeNull();
  });

  it('remembers each year with when it was fetched, across restarts', () => {
    const { fs, files } = fakeFs();
    const store = createHolidayStore(fs, FILE);

    expect(store.save(2026, DAYS, 1_000)).toBe(true);
    expect(store.save(2027, [], 2_000)).toBe(true);

    const reopened = createHolidayStore(fs, FILE);
    expect(reopened.load(2026)).toEqual({ fetchedAt: 1_000, days: DAYS });
    expect(reopened.load(2027)).toEqual({ fetchedAt: 2_000, days: [] });
    expect(reopened.load(2028)).toBeNull();
    // 다 쓴 뒤 바꿔 끼우므로 임시 파일이 남지 않는다.
    expect([...files.keys()]).toEqual([FILE]);
  });

  it('treats a broken file as empty and a broken year as missing, keeping the other years', () => {
    expect(createHolidayStore(fakeFs('{not json').fs, FILE).load(2026)).toBeNull();
    expect(createHolidayStore(fakeFs('[]').fs, FILE).load(2026)).toBeNull();

    const mixed = JSON.stringify({
      2026: { fetchedAt: 1, days: [{ date: 'Christmas', name: '성탄절' }] },
      2027: { fetchedAt: 2, days: DAYS },
      nonsense: { fetchedAt: 3, days: [] },
    });
    const store = createHolidayStore(fakeFs(mixed).fs, FILE);
    expect(store.load(2026)).toBeNull();
    expect(store.load(2027)).toEqual({ fetchedAt: 2, days: DAYS });
  });

  it('refuses a year out of range or days of the wrong shape, and reports a failed write', () => {
    const store = createHolidayStore(fakeFs().fs, FILE);
    expect(store.save(1999, DAYS, 1)).toBe(false);
    expect(store.save(2026, [{ date: '2026-13-01', name: 'x' }], 1)).toBe(false);
    expect(store.load(2026)).toBeNull();

    expect(createHolidayStore(fakeFs(undefined, true).fs, FILE).save(2026, DAYS, 1)).toBe(false);
  });

  it('keeps only the most recently fetched years', () => {
    const store = createHolidayStore(fakeFs().fs, FILE);
    for (let offset = 0; offset < 14; offset += 1) store.save(2020 + offset, DAYS, offset);

    expect(store.load(2020)).toBeNull();
    expect(store.load(2021)).toBeNull();
    expect(store.load(2022)).not.toBeNull();
    expect(store.load(2033)).not.toBeNull();
  });
});
