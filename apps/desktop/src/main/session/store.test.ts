import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createTokenStore, type SafeStorageLike, type TokenFileSystem } from './store';

const FILE = '/userData/session.bin';
const PREFIX = 'enc:';

const reverse = (text: string): string => text.split('').reverse().join('');

function fakeSafeStorage(available: boolean, shouldReEncrypt = false): SafeStorageLike {
  return {
    isAsyncEncryptionAvailable: async () => available,
    encryptStringAsync: async (plain) => Buffer.from(PREFIX + reverse(plain)),
    decryptStringAsync: async (encrypted) => {
      const text = encrypted.toString();
      if (!text.startsWith(PREFIX)) throw new Error('cannot decrypt');
      return { result: reverse(text.slice(PREFIX.length)), shouldReEncrypt };
    },
  };
}

function fakeFs(initial: Record<string, Buffer> = {}) {
  const files = new Map(Object.entries(initial));
  const fs: TokenFileSystem = {
    existsSync: (path) => files.has(path),
    readFileSync: (path) => {
      const data = files.get(path);
      if (!data) throw new Error('ENOENT');
      return data;
    },
    writeFileSync: vi.fn((path: string, data: Buffer) => {
      files.set(path, data);
    }),
    rmSync: vi.fn((path: string) => {
      files.delete(path);
    }),
  };
  return { fs, files };
}

describe('createTokenStore', () => {
  beforeEach(() => {
    vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
  });

  it('starts empty when nothing is saved', async () => {
    const { fs } = fakeFs();
    const store = createTokenStore({ safeStorage: fakeSafeStorage(true), fs, filePath: FILE });

    expect(await store.load()).toBeNull();
    expect(store.get()).toBeNull();
  });

  it('makes the token available in memory immediately, before the disk write finishes', () => {
    const { fs } = fakeFs();
    const store = createTokenStore({ safeStorage: fakeSafeStorage(true), fs, filePath: FILE });

    void store.set('token-123');

    expect(store.get()).toBe('token-123');
    expect(fs.writeFileSync).not.toHaveBeenCalled();
  });

  it('writes only the encrypted token to disk, with owner-only permissions', async () => {
    const { fs, files } = fakeFs();
    const store = createTokenStore({ safeStorage: fakeSafeStorage(true), fs, filePath: FILE });

    await store.set('token-123');

    expect(files.get(FILE)?.toString()).not.toContain('token-123');
    expect(fs.writeFileSync).toHaveBeenCalledWith(FILE, expect.any(Buffer), { mode: 0o600 });
  });

  it('restores a saved token in a new store instance', async () => {
    const { fs } = fakeFs();
    const safeStorage = fakeSafeStorage(true);
    await createTokenStore({ safeStorage, fs, filePath: FILE }).set('token-123');

    const restored = createTokenStore({ safeStorage, fs, filePath: FILE });

    expect(restored.get()).toBeNull();
    expect(await restored.load()).toBe('token-123');
    expect(restored.get()).toBe('token-123');
  });

  it('re-encrypts the file when the OS reports a rotated key', async () => {
    const { fs } = fakeFs({ [FILE]: Buffer.from(`${PREFIX}321-nekot`) });
    const store = createTokenStore({ safeStorage: fakeSafeStorage(true, true), fs, filePath: FILE });

    expect(await store.load()).toBe('token-123');
    expect(fs.writeFileSync).toHaveBeenCalledOnce();
  });

  it('keeps the token in memory only when encryption is unavailable', async () => {
    const { fs, files } = fakeFs();
    const store = createTokenStore({ safeStorage: fakeSafeStorage(false), fs, filePath: FILE });

    await store.set('token-123');

    expect(store.get()).toBe('token-123');
    expect(fs.writeFileSync).not.toHaveBeenCalled();
    expect(files.size).toBe(0);
  });

  it('does not read a token file when encryption is unavailable', async () => {
    const { fs } = fakeFs({ [FILE]: Buffer.from(`${PREFIX}321-nekot`) });
    const store = createTokenStore({ safeStorage: fakeSafeStorage(false), fs, filePath: FILE });

    expect(await store.load()).toBeNull();
  });

  it('discards a file that cannot be decrypted', async () => {
    const { fs, files } = fakeFs({ [FILE]: Buffer.from('garbage') });
    const store = createTokenStore({ safeStorage: fakeSafeStorage(true), fs, filePath: FILE });

    expect(await store.load()).toBeNull();
    expect(files.has(FILE)).toBe(false);
  });

  it('clears both memory and disk', async () => {
    const { fs, files } = fakeFs();
    const store = createTokenStore({ safeStorage: fakeSafeStorage(true), fs, filePath: FILE });
    await store.set('token-123');

    store.clear();

    expect(store.get()).toBeNull();
    expect(files.has(FILE)).toBe(false);
  });

  it('does not write a token that was cleared while it was being encrypted', async () => {
    const { fs, files } = fakeFs();
    const store = createTokenStore({ safeStorage: fakeSafeStorage(true), fs, filePath: FILE });

    const pending = store.set('token-123');
    store.clear();
    await pending;

    expect(store.get()).toBeNull();
    expect(files.has(FILE)).toBe(false);
  });

  it('keeps a login that happened while the saved token was still loading', async () => {
    const { fs } = fakeFs({ [FILE]: Buffer.from(`${PREFIX}dlo`) });
    const store = createTokenStore({ safeStorage: fakeSafeStorage(true), fs, filePath: FILE });

    const loading = store.load();
    await store.set('new');

    expect(await loading).toBe('new');
    expect(store.get()).toBe('new');
  });

  it('keeps the in-memory token when writing to disk fails', async () => {
    const { fs } = fakeFs();
    const failing: TokenFileSystem = {
      ...fs,
      writeFileSync: () => {
        throw new Error('EACCES');
      },
    };
    const store = createTokenStore({ safeStorage: fakeSafeStorage(true), fs: failing, filePath: FILE });

    await expect(store.set('token-123')).resolves.toBeUndefined();
    expect(store.get()).toBe('token-123');
  });
});
