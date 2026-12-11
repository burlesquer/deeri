import { z } from 'zod';
import { logError } from '../log';
import { userFileKey } from './credential-vault';

/** 한 시간 안에 실패한 인증이 이만큼이면 더 시도하지 못한다(틀린 비밀번호로 우리카드 계정이 잠기는 것을 막는다). */
export const VERIFY_FAILURES_PER_WINDOW = 3;
export const VERIFY_WINDOW_MS = 60 * 60 * 1000;

/** 지금 기준으로 아직 세는 실패 시각만 남긴다. (순수 계산) 미래 시각(시계를 되돌린 경우)도 센다. */
export const recentFailures = (times: readonly number[], now: number): number[] =>
  times.filter((at) => now - at < VERIFY_WINDOW_MS);

export const isVerifyLimited = (times: readonly number[], now: number): boolean =>
  recentFailures(times, now).length >= VERIFY_FAILURES_PER_WINDOW;

export const withFailure = (times: readonly number[], now: number): number[] => [...recentFailures(times, now), now];

/** node:fs 중 여기서 쓰는 부분 */
export interface LimiterFileSystem {
  existsSync(path: string): boolean;
  readFileSync(path: string, encoding: 'utf8'): string;
  writeFileSync(path: string, data: string): void;
  mkdirSync(path: string, options: { recursive: true }): unknown;
}

export interface VerifyLimiterOptions {
  fs: LimiterFileSystem;
  dir: string;
  filePath: string;
  now: () => number;
}

export interface VerifyLimiter {
  isLimited(userId: string): boolean;
  recordFailure(userId: string): void;
}

const fileSchema = z.record(z.array(z.number()));

/**
 * 이 PC에서의 인증 실패 기록. 앱을 껐다 켜도 이어지도록 보관함 옆에 저장한다.
 * 들어 있는 것은 (가린) 사용자 키와 실패 시각뿐이다.
 */
export function createVerifyLimiter({ fs, dir, filePath, now }: VerifyLimiterOptions): VerifyLimiter {
  const read = (): Record<string, number[]> => {
    try {
      if (!fs.existsSync(filePath)) return {};
      const parsed = fileSchema.safeParse(JSON.parse(fs.readFileSync(filePath, 'utf8')));
      return parsed.success ? parsed.data : {};
    } catch (error) {
      logError('welfare-limiter', error);
      return {};
    }
  };
  // 파일을 읽지 못해도 이번 실행 동안의 실패는 센다.
  let failures = read();

  return {
    isLimited: (userId) => isVerifyLimited(failures[userFileKey(userId)] ?? [], now()),
    recordFailure(userId) {
      const key = userFileKey(userId);
      failures = { ...failures, [key]: withFailure(failures[key] ?? [], now()) };
      try {
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(filePath, JSON.stringify(failures));
      } catch (error) {
        logError('welfare-limiter', error);
      }
    },
  };
}
