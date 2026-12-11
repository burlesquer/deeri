import { logError } from '../log';

/** Electron safeStorage 중 여기서 쓰는 부분 (동기 API는 Electron 45에서 폐기 예정이라 비동기만 쓴다) */
export interface SafeStorageLike {
  isAsyncEncryptionAvailable(): Promise<boolean>;
  encryptStringAsync(plain: string): Promise<Buffer>;
  decryptStringAsync(encrypted: Buffer): Promise<{ result: string; shouldReEncrypt: boolean }>;
}

/** node:fs 중 여기서 쓰는 부분 */
export interface TokenFileSystem {
  existsSync(path: string): boolean;
  readFileSync(path: string): Buffer;
  writeFileSync(path: string, data: Buffer, options: { mode: number }): void;
  rmSync(path: string, options: { force: boolean }): void;
}

export interface TokenStoreOptions {
  safeStorage: SafeStorageLike;
  fs: TokenFileSystem;
  /** app.getPath('userData') 아래의 파일 경로 */
  filePath: string;
}

export interface TokenStore {
  /** 디스크에 저장된 토큰을 메모리로 읽어 온다. 앱 시작 시 한 번 호출한다. */
  load(): Promise<string | null>;
  get(): string | null;
  /** 메모리에는 즉시 반영되고, 반환된 Promise는 디스크 저장이 끝나면 풀린다. 실패해도 거부되지 않는다. */
  set(token: string): Promise<void>;
  clear(): void;
}

const OWNER_ONLY = 0o600;

/**
 * 세션 토큰 보관소.
 * OS 암호화(safeStorage)를 쓸 수 있을 때만 디스크에 남기고, 아니면 메모리에만 둔다.
 * 평문 토큰은 어떤 경우에도 디스크에 쓰지 않는다.
 */
export function createTokenStore({ safeStorage, fs, filePath }: TokenStoreOptions): TokenStore {
  let token: string | null = null;
  // set/clear가 일어날 때마다 올라간다. 암호화를 기다리는 사이 상태가 바뀌면 오래된 쓰기를 버린다.
  let revision = 0;

  const removeFile = (): void => {
    try {
      fs.rmSync(filePath, { force: true });
    } catch (error) {
      logError('session-store', error);
    }
  };

  const persist = async (value: string, expectedRevision: number): Promise<void> => {
    try {
      if (!(await safeStorage.isAsyncEncryptionAvailable())) {
        // 메모리에만 둔다. 예전에 저장된 파일이 다음 실행 때 되살아나지 않게 지운다.
        if (revision === expectedRevision) removeFile();
        return;
      }
      const encrypted = await safeStorage.encryptStringAsync(value);
      if (revision !== expectedRevision) return;
      fs.writeFileSync(filePath, encrypted, { mode: OWNER_ONLY });
    } catch (error) {
      logError('session-store', error);
    }
  };

  return {
    async load() {
      const startRevision = revision;
      try {
        if (!(await safeStorage.isAsyncEncryptionAvailable()) || !fs.existsSync(filePath)) return token;
        const decrypted = await safeStorage.decryptStringAsync(fs.readFileSync(filePath));
        // 읽는 사이 로그인/로그아웃이 일어났다면 그쪽이 우선이다.
        if (revision !== startRevision) return token;
        token = decrypted.result.length > 0 ? decrypted.result : null;
        if (token && decrypted.shouldReEncrypt) await persist(token, revision);
      } catch (error) {
        // 다른 사용자/기기에서 암호화됐거나 손상된 파일은 버린다.
        logError('session-store', error);
        removeFile();
      }
      return token;
    },
    get: () => token,
    set(next) {
      token = next;
      revision += 1;
      return persist(next, revision);
    },
    clear() {
      token = null;
      revision += 1;
      removeFile();
    },
  };
}
