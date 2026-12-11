import { join } from 'node:path';
import { z } from 'zod';
import { logError } from '../log';
import type { SafeStorageLike } from '../session/store';
import { userFileKey, type VaultFileSystem } from '../welfare/credential-vault';

/** 이 PC에 저장하는 아사나 토큰과, 인증할 때 확인한 내 정보 */
const storedSchema = z.object({
  token: z.string().min(1),
  userGid: z.string().min(1),
  name: z.string(),
  email: z.string().nullable(),
  workspaceName: z.string(),
  verifiedAt: z.string(),
  /** 아사나가 이 토큰을 더는 받아 주지 않는다(401). 다시 인증할 때까지 회의실 예약이 잠긴다. */
  invalid: z.boolean(),
});
export type StoredAsanaAccount = z.infer<typeof storedSchema>;

export interface AsanaTokenVaultOptions {
  safeStorage: SafeStorageLike;
  fs: VaultFileSystem;
  /** app.getPath('userData') 아래의 폴더 */
  dir: string;
}

export interface AsanaTokenVault {
  load(userId: string): Promise<StoredAsanaAccount | null>;
  /** 저장했으면 true. 암호화를 쓸 수 없거나 쓰기에 실패하면 false이고 평문은 어디에도 남지 않는다. */
  save(userId: string, account: StoredAsanaAccount): Promise<boolean>;
  remove(userId: string): void;
}

const OWNER_ONLY = 0o600;
const SCOPE = 'asana-vault';

/**
 * 아사나 토큰 보관함. Deeri 사용자마다 파일 하나, OS 암호화(safeStorage)로만 저장한다.
 * 토큰은 아사나 호출에만 쓴다: 렌더러로도, Deeri 서버로도, 로그로도 나가지 않는다.
 */
export function createAsanaTokenVault({ safeStorage, fs, dir }: AsanaTokenVaultOptions): AsanaTokenVault {
  const fileOf = (userId: string): string => join(dir, `asana-${userFileKey(userId)}.bin`);

  const remove = (userId: string): void => {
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

  return {
    async load(userId) {
      const file = fileOf(userId);
      try {
        if (!(await available()) || !fs.existsSync(file)) return null;
        const decrypted = await safeStorage.decryptStringAsync(fs.readFileSync(file));
        const parsed = storedSchema.safeParse(JSON.parse(decrypted.result));
        if (parsed.success) return parsed.data;
      } catch {
        // 오류 내용에 복호화된 값이 섞일 수 있으므로 내용은 기록하지 않는다.
        logError(SCOPE, '저장된 아사나 토큰을 읽지 못해 지웁니다.');
      }
      // 다른 사용자/기기에서 암호화됐거나 손상된 파일은 버린다.
      remove(userId);
      return null;
    },
    async save(userId, account) {
      try {
        if (!(await available())) return false;
        const encrypted = await safeStorage.encryptStringAsync(JSON.stringify(storedSchema.parse(account)));
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(fileOf(userId), encrypted, { mode: OWNER_ONLY });
        return true;
      } catch {
        logError(SCOPE, '아사나 토큰을 저장하지 못했습니다.');
        return false;
      }
    },
    remove,
  };
}
