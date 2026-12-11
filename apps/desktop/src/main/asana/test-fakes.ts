import { vi } from 'vitest';
import type { SafeStorageLike } from '../session/store';
import type { VaultFileSystem } from '../welfare/credential-vault';

/** 테스트용 가짜 암호화와 파일 시스템 */
const PREFIX = 'enc:';
const reverse = (text: string): string => text.split('').reverse().join('');

export function fakeSafeStorage(available = true): SafeStorageLike {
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

export function fakeFs(): { fs: VaultFileSystem; files: Map<string, Buffer> } {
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
