import { beforeEach, describe, expect, test, vi } from 'vitest';
import { fakeFs, fakeSafeStorage } from '../asana/test-fakes';
import { createMailplugStore, EMPTY_CACHE, EMPTY_STORED, type StoredMailplug } from './store';

const DIR = '/userData/mailplug';
const STORED: StoredMailplug = {
  account: {
    employeeId: 7,
    name: '홍길동',
    position: '선임',
    department: '플랫폼팀',
    verifiedAt: '2026-12-10T01:00:00.000Z',
    checkedAt: '2026-12-10T01:00:00.000Z',
    expired: false,
  },
  line: { approvers: [{ userid: 'sky', name: '김하늘', position: '팀장', department: '플랫폼팀' }], references: [] },
  cache: { ...EMPTY_CACHE, people: { at: 1, data: [] } },
};

describe('createMailplugStore', () => {
  beforeEach(() => {
    vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
  });

  test('starts empty', async () => {
    const store = createMailplugStore({ safeStorage: fakeSafeStorage(), fs: fakeFs().fs, dir: DIR });
    expect(await store.load('u1')).toEqual(EMPTY_STORED);
  });

  test('writes only encrypted bytes, one file per user', async () => {
    const { fs, files } = fakeFs();
    const store = createMailplugStore({ safeStorage: fakeSafeStorage(), fs, dir: DIR });

    expect(await store.save('u1', STORED)).toBe(true);
    await store.save('u2', EMPTY_STORED);

    expect(files.size).toBe(2);
    for (const data of files.values()) expect(data.toString()).not.toContain('홍길동');
  });

  test('reads back what another instance saved', async () => {
    const { fs } = fakeFs();
    await createMailplugStore({ safeStorage: fakeSafeStorage(), fs, dir: DIR }).save('u1', STORED);

    const reopened = createMailplugStore({ safeStorage: fakeSafeStorage(), fs, dir: DIR });

    expect(await reopened.load('u1')).toEqual(STORED);
    expect(await reopened.load('u2')).toEqual(EMPTY_STORED);
  });

  test('saves nothing to disk when encryption is unavailable, but keeps it for this run', async () => {
    const { fs, files } = fakeFs();
    const store = createMailplugStore({ safeStorage: fakeSafeStorage(false), fs, dir: DIR });

    expect(await store.save('u1', STORED)).toBe(false);

    expect(files.size).toBe(0);
    expect(await store.load('u1')).toEqual(STORED);
  });

  test('throws away a file it cannot decrypt', async () => {
    const { fs, files } = fakeFs();
    await createMailplugStore({ safeStorage: fakeSafeStorage(), fs, dir: DIR }).save('u1', STORED);
    const [path] = [...files.keys()];
    files.set(path as string, Buffer.from('garbage'));

    const store = createMailplugStore({ safeStorage: fakeSafeStorage(), fs, dir: DIR });

    expect(await store.load('u1')).toEqual(EMPTY_STORED);
    expect(files.size).toBe(0);
  });

  test('drops only a broken cache or line and keeps the account', async () => {
    const { fs, files } = fakeFs();
    const safeStorage = fakeSafeStorage();
    const broken = { ...STORED, line: { approvers: 'nope' }, cache: { annuals: 3 } };
    await createMailplugStore({ safeStorage, fs, dir: DIR }).save('u1', broken as unknown as StoredMailplug);
    expect(files.size).toBe(1);

    const loaded = await createMailplugStore({ safeStorage, fs, dir: DIR }).load('u1');

    expect(loaded.account).toEqual(STORED.account);
    expect(loaded.line).toBeNull();
    expect(loaded.cache).toEqual(EMPTY_CACHE);
  });

  test('remove deletes the file and the memory of it', async () => {
    const { fs, files } = fakeFs();
    const store = createMailplugStore({ safeStorage: fakeSafeStorage(), fs, dir: DIR });
    await store.save('u1', STORED);

    store.remove('u1');

    expect(files.size).toBe(0);
    expect(await store.load('u1')).toEqual(EMPTY_STORED);
  });
});
