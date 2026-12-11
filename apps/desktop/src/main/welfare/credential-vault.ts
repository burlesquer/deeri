import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { collectorCredentialsSchema, type CollectorCredentials } from '@deeri/shared';
import { z } from 'zod';
import { logError } from '../log';
import type { SafeStorageLike } from '../session/store';

/** node:fs 중 여기서 쓰는 부분 */
export interface VaultFileSystem {
  existsSync(path: string): boolean;
  readFileSync(path: string): Buffer;
  writeFileSync(path: string, data: Buffer, options: { mode: number }): void;
  rmSync(path: string, options: { force: boolean }): void;
  mkdirSync(path: string, options: { recursive: true }): unknown;
}

/** 이 PC에 저장하는 우리카드 계정 한 벌 */
export interface StoredCredentials extends CollectorCredentials {
  /**
   * 카드번호 전체(숫자 16자리). 인증 성공을 서버에 알릴 때 보낸다(장부에 찍힌다).
   * 전체 번호를 받기 전에 저장한 계정은 null이고, 끝 4자리(cardSuffix)만으로 수집은 계속할 수 있다.
   */
  cardNumber: string | null;
  /** 인증 성공을 서버에 알렸는지. 알리지 못했으면(네트워크 등) 다음 수집 때 다시 알린다. */
  reported: boolean;
}

export interface CredentialVaultOptions {
  safeStorage: SafeStorageLike;
  fs: VaultFileSystem;
  /** app.getPath('userData') 아래의 폴더 */
  dir: string;
}

export interface CredentialVault {
  /** OS 암호화를 쓸 수 있는지. 못 쓰면 아무것도 저장하지 않는다. */
  available(): Promise<boolean>;
  load(userId: string): Promise<StoredCredentials | null>;
  /** 저장했으면 true. 암호화를 쓸 수 없거나 쓰기에 실패하면 false이고 평문은 어디에도 남지 않는다. */
  save(userId: string, credentials: StoredCredentials): Promise<boolean>;
  remove(userId: string): void;
}

const OWNER_ONLY = 0o600;
const storedSchema = collectorCredentialsSchema.extend({
  cardNumber: z.string().regex(/^\d{16}$/).nullable().default(null),
  reported: z.boolean(),
});

/** 파일 이름에 사용자 id를 그대로 쓰지 않는다(경로 문자가 섞여도 안전하게). */
export const userFileKey = (userId: string): string => createHash('sha256').update(userId).digest('hex').slice(0, 32);

/**
 * 우리카드 계정 보관함. Deeri 사용자마다 파일 하나, OS 암호화(safeStorage)로만 저장한다.
 * 이 값은 수집기에만 건넨다: 렌더러로도, 서버로도, 로그로도 나가지 않는다.
 * 로그아웃해도 남고, 탈퇴하거나 팀을 나가거나 서버의 계정이 없어지면 지운다.
 */
export function createCredentialVault({ safeStorage, fs, dir }: CredentialVaultOptions): CredentialVault {
  const fileOf = (userId: string): string => join(dir, `account-${userFileKey(userId)}.bin`);

  const remove = (userId: string): void => {
    try {
      fs.rmSync(fileOf(userId), { force: true });
    } catch (error) {
      logError('welfare-vault', error);
    }
  };

  const available = async (): Promise<boolean> => {
    try {
      return await safeStorage.isAsyncEncryptionAvailable();
    } catch (error) {
      logError('welfare-vault', error);
      return false;
    }
  };

  return {
    available,
    async load(userId) {
      const file = fileOf(userId);
      try {
        if (!(await available()) || !fs.existsSync(file)) return null;
        const decrypted = await safeStorage.decryptStringAsync(fs.readFileSync(file));
        const parsed = storedSchema.safeParse(JSON.parse(decrypted.result));
        if (parsed.success) return parsed.data;
      } catch {
        // 오류 내용에 복호화된 값이 섞일 수 있으므로 내용은 기록하지 않는다.
        logError('welfare-vault', '저장된 우리카드 계정을 읽지 못해 지웁니다.');
      }
      // 다른 사용자/기기에서 암호화됐거나 손상된 파일은 버린다.
      remove(userId);
      return null;
    },
    async save(userId, credentials) {
      try {
        if (!(await available())) return false;
        const encrypted = await safeStorage.encryptStringAsync(JSON.stringify(storedSchema.parse(credentials)));
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(fileOf(userId), encrypted, { mode: OWNER_ONLY });
        return true;
      } catch {
        logError('welfare-vault', '우리카드 계정을 저장하지 못했습니다.');
        return false;
      }
    },
    remove,
  };
}
