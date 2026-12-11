import { join } from 'node:path';
import { z } from 'zod';
import { logError } from '../log';
import type { SafeStorageLike } from '../session/store';
import { userFileKey, type VaultFileSystem } from '../welfare/credential-vault';

/**
 * 이 PC에 두는 주차 자료: 아이파킹 로그인을 확인한 기록. (어느 신청에 적용을 시작했는지는 서버가 '적용 중'으로 기억한다.)
 * Deeri 사용자마다 파일 하나, OS 암호화(safeStorage)로만 저장한다. 로그인 자체(쿠키)는 전용 브라우저 프로필에 있다.
 */
const accountSchema = z.object({
  store: z.string(),
  parkingLot: z.string(),
  verifiedAt: z.string(),
  checkedAt: z.string(),
  /** 아이파킹 로그인이 풀렸다. 다시 로그인할 때까지 주차가 잠긴다. */
  expired: z.boolean(),
});
export type StoredParkingAccount = z.infer<typeof accountSchema>;

const storedSchema = z.object({
  account: accountSchema.nullable().catch(null),
});
export type StoredParking = z.infer<typeof storedSchema>;

export const EMPTY_PARKING: StoredParking = { account: null };

export interface ParkingStoreOptions {
  safeStorage: SafeStorageLike;
  fs: VaultFileSystem;
  /** app.getPath('userData') 아래의 폴더 */
  dir: string;
}

export interface ParkingStore {
  load(userId: string): Promise<StoredParking>;
  /** 저장했으면 true. 암호화를 쓸 수 없거나 쓰기에 실패하면 false이고 평문은 어디에도 남지 않는다. */
  save(userId: string, stored: StoredParking): Promise<boolean>;
  remove(userId: string): void;
}

const OWNER_ONLY = 0o600;
const SCOPE = 'parking-store';

export function createParkingStore({ safeStorage, fs, dir }: ParkingStoreOptions): ParkingStore {
  const fileOf = (userId: string): string => join(dir, `parking-${userFileKey(userId)}.bin`);
  const memo = new Map<string, StoredParking>();

  const remove = (userId: string): void => {
    memo.delete(userId);
    try {
      fs.rmSync(fileOf(userId), { force: true });
    } catch (error) {
      logError(SCOPE, error);
    }
  };

  const available = async (): Promise<boolean> => {
    try {
      return await safeStorage.isAsyncEncryptionAvailable();
    } catch (error) {
      logError(SCOPE, error);
      return false;
    }
  };

  const read = async (userId: string): Promise<StoredParking> => {
    const file = fileOf(userId);
    try {
      if (!(await available()) || !fs.existsSync(file)) return EMPTY_PARKING;
      const decrypted = await safeStorage.decryptStringAsync(fs.readFileSync(file));
      const parsed = storedSchema.safeParse(JSON.parse(decrypted.result));
      if (parsed.success) return parsed.data;
    } catch {
      // 오류 내용에 복호화된 값이 섞일 수 있으므로 내용은 기록하지 않는다.
      logError(SCOPE, '저장된 주차 자료를 읽지 못해 지웁니다.');
    }
    // 다른 사용자/기기에서 암호화됐거나 손상된 파일은 버린다.
    remove(userId);
    return EMPTY_PARKING;
  };

  return {
    async load(userId) {
      const known = memo.get(userId);
      if (known) return known;
      const stored = await read(userId);
      memo.set(userId, stored);
      return stored;
    },
    async save(userId, stored) {
      memo.set(userId, stored);
      try {
        if (!(await available())) return false;
        const encrypted = await safeStorage.encryptStringAsync(JSON.stringify(stored));
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(fileOf(userId), encrypted, { mode: OWNER_ONLY });
        return true;
      } catch {
        logError(SCOPE, '주차 자료를 저장하지 못했습니다.');
        return false;
      }
    },
    remove,
  };
}
