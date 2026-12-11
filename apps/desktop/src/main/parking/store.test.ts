import { beforeEach, describe, expect, test, vi } from 'vitest';
import { fakeFs, fakeSafeStorage } from '../asana/test-fakes';
import { createParkingStore, EMPTY_PARKING, type StoredParking } from './store';

const DIR = '/userData/parking';
const STORED: StoredParking = {
  account: {
    store: '디리 본사',
    parkingLot: '디리타워 주차장',
    verifiedAt: '2026-12-10T01:00:00.000Z',
    checkedAt: '2026-12-10T01:00:00.000Z',
    expired: false,
  },
};

describe('createParkingStore', () => {
  beforeEach(() => {
    vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
  });

  test('starts empty', async () => {
    const store = createParkingStore({ safeStorage: fakeSafeStorage(), fs: fakeFs().fs, dir: DIR });
    expect(await store.load('u1')).toEqual(EMPTY_PARKING);
  });

  test('writes only encrypted bytes and reads them back in another instance', async () => {
    const { fs, files } = fakeFs();
    expect(await createParkingStore({ safeStorage: fakeSafeStorage(), fs, dir: DIR }).save('u1', STORED)).toBe(true);

    expect(files.size).toBe(1);
    for (const data of files.values()) expect(data.toString()).not.toContain('디리타워');
    const reopened = createParkingStore({ safeStorage: fakeSafeStorage(), fs, dir: DIR });
    expect(await reopened.load('u1')).toEqual(STORED);
    expect(await reopened.load('u2')).toEqual(EMPTY_PARKING);
  });

  test('keeps it for this run but not on disk when encryption is unavailable', async () => {
    const { fs, files } = fakeFs();
    const store = createParkingStore({ safeStorage: fakeSafeStorage(false), fs, dir: DIR });

    expect(await store.save('u1', STORED)).toBe(false);
    expect(files.size).toBe(0);
    expect(await store.load('u1')).toEqual(STORED);
  });

  test('forgets a user', async () => {
    const { fs, files } = fakeFs();
    const store = createParkingStore({ safeStorage: fakeSafeStorage(), fs, dir: DIR });
    await store.save('u1', STORED);

    store.remove('u1');

    expect(files.size).toBe(0);
    expect(await store.load('u1')).toEqual(EMPTY_PARKING);
  });
});
