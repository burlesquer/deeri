import type { VerificationPurpose } from '@deeri/shared';

interface Entry {
  token: string;
  expiresAt: number;
}

export interface VerificationVault {
  put(purpose: VerificationPurpose, token: string, expiresInSeconds: number): void;
  /** 만료되지 않은 토큰만 돌려준다. */
  get(purpose: VerificationPurpose): string | null;
  clear(purpose: VerificationPurpose): void;
  /** 로그아웃하거나 사용자가 바뀌면 남은 토큰을 모두 버린다. */
  clearAll(): void;
}

const MS_PER_SECOND = 1000;

/** 슬랙 인증 토큰은 메인 프로세스 메모리에만 두고, 렌더러에는 "인증됨" 사실만 알린다. */
export function createVerificationVault(now: () => number = Date.now): VerificationVault {
  let entries: Partial<Record<VerificationPurpose, Entry>> = {};

  return {
    put(purpose, token, expiresInSeconds) {
      entries = { ...entries, [purpose]: { token, expiresAt: now() + expiresInSeconds * MS_PER_SECOND } };
    },
    get(purpose) {
      const entry = entries[purpose];
      if (!entry) return null;
      return entry.expiresAt > now() ? entry.token : null;
    },
    clear(purpose) {
      entries = { ...entries, [purpose]: undefined };
    },
    clearAll() {
      entries = {};
    },
  };
}
