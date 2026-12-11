import { join } from 'node:path';
import { z } from 'zod';
import { mailplugLineSchema, type MailplugAnnual, type MailplugDoc, type MailplugForm, type MailplugLeave, type MailplugLine, type MailplugPerson } from '../../common/mailplug';
import { logError } from '../log';
import type { SafeStorageLike } from '../session/store';
import { userFileKey, type VaultFileSystem } from '../welfare/credential-vault';

/**
 * 이 PC에 두는 메일플러그 자료: 계정 정보, 저장한 결재선, 불러온 연차 자료(캐시).
 * Deeri 사용자마다 파일 하나, OS 암호화(safeStorage)로만 저장한다. Deeri 서버로는 가지 않는다.
 * 로그인 자체(쿠키와 키)는 여기가 아니라 전용 브라우저 프로필에 있다.
 */
const stamp = { at: z.number() };

const accountSchema = z.object({
  employeeId: z.number(),
  name: z.string(),
  position: z.string(),
  department: z.string(),
  verifiedAt: z.string(),
  checkedAt: z.string(),
  /** 메일플러그 로그인이 풀렸다. 다시 로그인할 때까지 연차가 잠긴다. */
  expired: z.boolean(),
});
export type StoredMailplugAccount = z.infer<typeof accountSchema>;

export interface MailplugCache {
  annuals: { at: number; data: readonly MailplugAnnual[] } | null;
  /** 휴가 종류. 남은 연차와 함께 받는다. */
  forms: readonly MailplugForm[] | null;
  docs: { at: number; data: readonly MailplugDoc[] } | null;
  people: { at: number; data: readonly MailplugPerson[] } | null;
  months: Readonly<Record<string, { at: number; leaves: readonly MailplugLeave[] }>>;
}

export interface StoredMailplug {
  account: StoredMailplugAccount | null;
  line: MailplugLine | null;
  cache: MailplugCache;
}

export const EMPTY_CACHE: MailplugCache = { annuals: null, forms: null, docs: null, people: null, months: {} };
export const EMPTY_STORED: StoredMailplug = { account: null, line: null, cache: EMPTY_CACHE };

// 캐시는 우리가 쓴 것을 다시 읽는 것이라 겉모양만 확인한다. 어긋나면 캐시만 버린다.
const cacheSchema = z.object({
  annuals: z.object({ ...stamp, data: z.array(z.unknown()) }).nullable(),
  // 종류를 보관하기 전에 쓴 파일에는 없다.
  forms: z.array(z.unknown()).nullable().default(null),
  docs: z.object({ ...stamp, data: z.array(z.unknown()) }).nullable(),
  people: z.object({ ...stamp, data: z.array(z.unknown()) }).nullable(),
  months: z.record(z.object({ ...stamp, leaves: z.array(z.unknown()) })),
});

const storedSchema = z.object({
  // 계정이 어긋나도 저장한 결재선은 살린다.
  account: accountSchema.nullable().catch(null),
  line: mailplugLineSchema.nullable().catch(null),
  cache: cacheSchema.catch(EMPTY_CACHE as z.infer<typeof cacheSchema>),
});

export interface MailplugStoreOptions {
  safeStorage: SafeStorageLike;
  fs: VaultFileSystem;
  /** app.getPath('userData') 아래의 폴더 */
  dir: string;
}

export interface MailplugStore {
  load(userId: string): Promise<StoredMailplug>;
  /** 저장했으면 true. 암호화를 쓸 수 없거나 쓰기에 실패하면 false이고 평문은 어디에도 남지 않는다. */
  save(userId: string, stored: StoredMailplug): Promise<boolean>;
  remove(userId: string): void;
}

const OWNER_ONLY = 0o600;
const SCOPE = 'mailplug-store';

export function createMailplugStore({ safeStorage, fs, dir }: MailplugStoreOptions): MailplugStore {
  const fileOf = (userId: string): string => join(dir, `mailplug-${userFileKey(userId)}.bin`);
  /** 화면을 열 때마다 복호화하지 않도록 읽은 것을 기억해 둔다. */
  const memo = new Map<string, StoredMailplug>();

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

  const read = async (userId: string): Promise<StoredMailplug> => {
    const file = fileOf(userId);
    try {
      if (!(await available()) || !fs.existsSync(file)) return EMPTY_STORED;
      const decrypted = await safeStorage.decryptStringAsync(fs.readFileSync(file));
      const parsed = storedSchema.safeParse(JSON.parse(decrypted.result));
      if (parsed.success) return parsed.data as StoredMailplug;
    } catch {
      // 오류 내용에 복호화된 값이 섞일 수 있으므로 내용은 기록하지 않는다.
      logError(SCOPE, '저장된 메일플러그 자료를 읽지 못해 지웁니다.');
    }
    // 다른 사용자/기기에서 암호화됐거나 손상된 파일은 버린다.
    remove(userId);
    return EMPTY_STORED;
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
        logError(SCOPE, '메일플러그 자료를 저장하지 못했습니다.');
        return false;
      }
    },
    remove,
  };
}
