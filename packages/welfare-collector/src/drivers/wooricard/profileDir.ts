import { mkdir, mkdtemp, readdir, rm } from 'node:fs/promises';
import path from 'node:path';

/**
 * 작업마다 쓰고 버리는 브라우저 프로필 폴더.
 * 은행 세션 쿠키가 PC에 남지 않도록 작업이 끝나면 통째로 지운다.
 */

export const PROFILE_PREFIX = 'deeri-wc-';
/** 브라우저가 막 꺼진 직후에는 Windows가 파일을 잠깐 잡고 있어 삭제가 실패할 수 있다. */
const REMOVE_RETRIES = 10;
const REMOVE_RETRY_DELAY_MS = 200;

async function removeDir(dir: string): Promise<boolean> {
  try {
    await rm(dir, { recursive: true, force: true, maxRetries: REMOVE_RETRIES, retryDelay: REMOVE_RETRY_DELAY_MS });
    return true;
  } catch {
    return false;
  }
}

/**
 * 지난 실행이 비정상 종료하며 남긴 프로필 폴더를 지운다. 지운 개수를 돌려준다.
 * 우리가 만든 이름(PROFILE_PREFIX)의 폴더만 건드린다.
 */
export async function sweepProfileDirs(root: string): Promise<number> {
  const entries = await readdir(root, { withFileTypes: true }).catch(() => []);
  const leftovers = entries.filter((entry) => entry.isDirectory() && entry.name.startsWith(PROFILE_PREFIX));
  const removed = await Promise.all(leftovers.map((entry) => removeDir(path.join(root, entry.name))));
  return removed.filter(Boolean).length;
}

/** root 아래에 새 프로필 폴더를 만든다. root가 없으면 만든다. */
export async function createProfileDir(root: string): Promise<string> {
  await mkdir(root, { recursive: true });
  return mkdtemp(path.join(root, PROFILE_PREFIX));
}

/** 프로필 폴더를 지운다. 지웠는지를 돌려준다(못 지운 것은 다음 작업 시작 때 다시 쓸어낸다). */
export function removeProfileDir(dir: string): Promise<boolean> {
  return removeDir(dir);
}
