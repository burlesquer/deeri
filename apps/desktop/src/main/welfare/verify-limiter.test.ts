import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createVerifyLimiter,
  isVerifyLimited,
  recentFailures,
  VERIFY_WINDOW_MS,
  withFailure,
  type LimiterFileSystem,
} from './verify-limiter';

const T0 = 1_800_000_000_000;
const MINUTE = 60_000;

describe('verify limiter rules', () => {
  it('allows up to two failures within the hour and refuses after the third', () => {
    expect(isVerifyLimited([], T0)).toBe(false);
    expect(isVerifyLimited([T0 - MINUTE, T0 - 2 * MINUTE], T0)).toBe(false);
    expect(isVerifyLimited([T0 - MINUTE, T0 - 2 * MINUTE, T0 - 3 * MINUTE], T0)).toBe(true);
  });

  it('forgets failures once they are an hour old (rolling window)', () => {
    const times = [T0 - VERIFY_WINDOW_MS, T0 - 30 * MINUTE, T0 - MINUTE];

    expect(recentFailures(times, T0)).toEqual([T0 - 30 * MINUTE, T0 - MINUTE]);
    expect(isVerifyLimited(times, T0)).toBe(false);
    expect(isVerifyLimited([T0 - VERIFY_WINDOW_MS + 1, T0 - 30 * MINUTE, T0 - MINUTE], T0)).toBe(true);
  });

  it('adds a failure without mutating the list and drops expired ones', () => {
    const times = [T0 - 2 * VERIFY_WINDOW_MS, T0 - MINUTE];

    expect(withFailure(times, T0)).toEqual([T0 - MINUTE, T0]);
    expect(times).toHaveLength(2);
  });
});

function fakeFs(initial: string | null = null) {
  let content = initial;
  const fs: LimiterFileSystem = {
    existsSync: () => content !== null,
    readFileSync: () => content ?? '',
    writeFileSync: vi.fn((_path: string, data: string) => {
      content = data;
    }),
    mkdirSync: vi.fn(),
  };
  return { fs, read: () => content };
}

describe('createVerifyLimiter', () => {
  const options = (fs: LimiterFileSystem, now: () => number) => ({ fs, dir: '/w', filePath: '/w/verify-attempts.json', now });

  beforeEach(() => {
    vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
  });

  it('limits a user after three failures and frees them an hour after the first', () => {
    let now = T0;
    const limiter = createVerifyLimiter(options(fakeFs().fs, () => now));

    limiter.recordFailure('u1');
    limiter.recordFailure('u1');
    expect(limiter.isLimited('u1')).toBe(false);
    limiter.recordFailure('u1');
    expect(limiter.isLimited('u1')).toBe(true);

    now = T0 + VERIFY_WINDOW_MS;
    expect(limiter.isLimited('u1')).toBe(false);
  });

  it('counts each user separately', () => {
    const limiter = createVerifyLimiter(options(fakeFs().fs, () => T0));
    for (let i = 0; i < 3; i += 1) limiter.recordFailure('u1');

    expect(limiter.isLimited('u1')).toBe(true);
    expect(limiter.isLimited('u2')).toBe(false);
  });

  it('survives a restart and stores no user id in the clear', () => {
    const disk = fakeFs();
    const first = createVerifyLimiter(options(disk.fs, () => T0));
    for (let i = 0; i < 3; i += 1) first.recordFailure('user-123');

    const second = createVerifyLimiter(options(disk.fs, () => T0 + MINUTE));

    expect(second.isLimited('user-123')).toBe(true);
    expect(disk.read()).not.toContain('user-123');
  });

  it('starts clean from a corrupt file and keeps counting when the disk cannot be written', () => {
    const disk = fakeFs('{not json');
    const fs: LimiterFileSystem = {
      ...disk.fs,
      writeFileSync: () => {
        throw new Error('EACCES');
      },
    };
    const limiter = createVerifyLimiter(options(fs, () => T0));

    expect(limiter.isLimited('u1')).toBe(false);
    for (let i = 0; i < 3; i += 1) limiter.recordFailure('u1');
    expect(limiter.isLimited('u1')).toBe(true);
  });
});
