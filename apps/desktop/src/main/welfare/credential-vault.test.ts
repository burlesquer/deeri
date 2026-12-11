import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SafeStorageLike } from '../session/store';
import { createCredentialVault, userFileKey, type StoredCredentials, type VaultFileSystem } from './credential-vault';

const DIR = '/userData/welfare';
const PREFIX = 'enc:';
const SECRET: StoredCredentials = {
  loginId: 'deekee01',
  password: 'p@ssw0rd!',
  cardSuffix: '3456',
  cardNumber: '1234567890123456',
  reported: true,
};

const reverse = (text: string): string => text.split('').reverse().join('');

function fakeSafeStorage(available: boolean): SafeStorageLike {
  return {
    isAsyncEncryptionAvailable: async () => available,
    encryptStringAsync: async (plain) => Buffer.from(PREFIX + reverse(plain)),
    decryptStringAsync: async (encrypted) => {
      const text = encrypted.toString();
      if (!text.startsWith(PREFIX)) throw new Error('cannot decrypt');
      return { result: reverse(text.slice(PREFIX.length)), shouldReEncrypt: false };
    },
  };
}

function fakeFs() {
  const files = new Map<string, Buffer>();
  const fs: VaultFileSystem = {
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
    mkdirSync: vi.fn(),
  };
  return { fs, files };
}

/** 저장된 파일이 정확히 하나일 때 그것 */
function onlyFile(files: Map<string, Buffer>): [string, Buffer] {
  const [entry] = [...files.entries()];
  if (!entry || files.size !== 1) throw new Error('expected exactly one file');
  return entry;
}

describe('createCredentialVault', () => {
  let stderr: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
  });

  it('has nothing for a user who never verified on this PC', async () => {
    const vault = createCredentialVault({ safeStorage: fakeSafeStorage(true), fs: fakeFs().fs, dir: DIR });

    expect(await vault.load('u1')).toBeNull();
  });

  it('round-trips the credentials of one user and keeps users apart', async () => {
    const vault = createCredentialVault({ safeStorage: fakeSafeStorage(true), fs: fakeFs().fs, dir: DIR });

    expect(await vault.save('u1', SECRET)).toBe(true);

    expect(await vault.load('u1')).toEqual(SECRET);
    expect(await vault.load('u2')).toBeNull();
  });

  it('never writes the password or the login id in the clear, nor the user id in the file name', async () => {
    const { fs, files } = fakeFs();
    const vault = createCredentialVault({ safeStorage: fakeSafeStorage(true), fs, dir: DIR });

    await vault.save('../u1', SECRET);

    const [path, data] = onlyFile(files);
    expect(data.toString()).not.toContain(SECRET.password);
    expect(data.toString()).not.toContain(SECRET.loginId);
    expect(data.toString()).not.toContain('1234567890123456');
    expect(path).not.toContain('u1');
    expect(path).toContain(userFileKey('../u1'));
    expect(fs.writeFileSync).toHaveBeenCalledWith(path, data, { mode: 0o600 });
  });

  it('refuses to store anything when OS encryption is unavailable', async () => {
    const { fs, files } = fakeFs();
    const vault = createCredentialVault({ safeStorage: fakeSafeStorage(false), fs, dir: DIR });

    expect(await vault.available()).toBe(false);
    expect(await vault.save('u1', SECRET)).toBe(false);
    expect(files.size).toBe(0);
    expect(await vault.load('u1')).toBeNull();
  });

  it('removes the entry of one user only', async () => {
    const vault = createCredentialVault({ safeStorage: fakeSafeStorage(true), fs: fakeFs().fs, dir: DIR });
    await vault.save('u1', SECRET);
    await vault.save('u2', SECRET);

    vault.remove('u1');

    expect(await vault.load('u1')).toBeNull();
    expect(await vault.load('u2')).toEqual(SECRET);
  });

  it('discards a file it cannot decrypt or that has the wrong shape', async () => {
    const { fs, files } = fakeFs();
    const vault = createCredentialVault({ safeStorage: fakeSafeStorage(true), fs, dir: DIR });
    await vault.save('u1', SECRET);
    const [path] = onlyFile(files);

    files.set(path, Buffer.from('garbage'));
    expect(await vault.load('u1')).toBeNull();
    expect(files.size).toBe(0);

    files.set(path, Buffer.from(PREFIX + reverse(JSON.stringify({ loginId: 'x' }))));
    expect(await vault.load('u1')).toBeNull();
    expect(files.size).toBe(0);
  });

  it('still reads an entry saved before the full card number was collected', async () => {
    const { fs, files } = fakeFs();
    const vault = createCredentialVault({ safeStorage: fakeSafeStorage(true), fs, dir: DIR });
    await vault.save('u1', SECRET);
    const [path] = onlyFile(files);
    const legacy = { loginId: 'deekee01', password: 'p@ssw0rd!', cardSuffix: '3456', reported: true };
    files.set(path, Buffer.from(PREFIX + reverse(JSON.stringify(legacy))));

    expect(await vault.load('u1')).toEqual({ ...legacy, cardNumber: null });
  });

  it('reports a failed write as not saved and never logs the secret', async () => {
    const { fs } = fakeFs();
    const failing: VaultFileSystem = {
      ...fs,
      writeFileSync: () => {
        throw new Error(`EACCES ${SECRET.password}`);
      },
    };
    const vault = createCredentialVault({ safeStorage: fakeSafeStorage(true), fs: failing, dir: DIR });

    expect(await vault.save('u1', SECRET)).toBe(false);
    expect(stderr.mock.calls.flat().join('')).not.toContain(SECRET.password);
  });
});
