import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { SessionResult } from '@deeri/shared';
import * as crypto from '../src/lib/crypto.js';
import {
  call,
  createTestApp,
  dataOf,
  PASSWORD,
  signupPersonal,
  verify,
  type TestContext,
} from './helpers/testApp.js';

// 실제 구현을 그대로 쓰되, 비밀번호 대조가 몇 번 일어났는지만 센다.
vi.mock('../src/lib/crypto.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/lib/crypto.js')>();
  return { ...actual, verifyPassword: vi.fn(actual.verifyPassword) };
});

const HOUR_MS = 60 * 60 * 1000;
const SLACK = 'U0000AAAA';
const LOGIN_ID = 'deekee_01';
const UNKNOWN_ID = 'nobody_here';
const WRONG = 'not-the-password';
const BLOCKED_BODY = {
  success: false,
  data: null,
  error: {
    code: 'RATE_LIMITED',
    message: '로그인 시도가 너무 많습니다. 잠시 후 다시 시도하거나 비밀번호를 초기화해 주세요.',
  },
};

let ctx: TestContext;

beforeEach(async () => {
  ctx = await createTestApp();
  await signupPersonal(ctx, SLACK, LOGIN_ID);
});
afterEach(async () => {
  await ctx.app.close();
});

const login = (loginId: string, password: string) =>
  call<SessionResult>(ctx, 'POST', '/auth/login', { body: { loginId, password } });
const failTimes = async (loginId: string, times: number) => {
  for (let i = 0; i < times; i += 1) {
    const res = await login(loginId, WRONG);
    expect(res.status).toBe(401);
  }
};
const failureRows = () =>
  Number(ctx.db.prepare('SELECT COUNT(*) AS n FROM login_failures').get()?.['n']);

describe('per-account cap on failed logins', () => {
  test('nine failures still let the right password in', async () => {
    await failTimes(LOGIN_ID, 9);

    expect((await login(LOGIN_ID, PASSWORD)).status).toBe(200);
  });

  test('after ten failures even the right password is RATE_LIMITED', async () => {
    await failTimes(LOGIN_ID, 10);

    const blocked = await login(LOGIN_ID, PASSWORD);

    expect(blocked.status).toBe(429);
    expect(blocked.body).toEqual(BLOCKED_BODY);
  });

  test('blocked attempts do no password work at all', async () => {
    await failTimes(LOGIN_ID, 10);
    const verifyPassword = vi.mocked(crypto.verifyPassword);
    verifyPassword.mockClear();

    for (let i = 0; i < 5; i += 1) expect((await login(LOGIN_ID, WRONG)).status).toBe(429);
    expect((await login(UNKNOWN_ID, WRONG)).status).toBe(401);

    expect(verifyPassword).toHaveBeenCalledTimes(1); // 막히지 않은 마지막 한 번뿐
  });

  test('the window rolls: failures older than an hour stop counting', async () => {
    await failTimes(LOGIN_ID, 5);
    ctx.clock.advance(HOUR_MS / 2);
    await failTimes(LOGIN_ID, 5);
    expect((await login(LOGIN_ID, PASSWORD)).status).toBe(429);

    ctx.clock.advance(HOUR_MS / 2 + 1);

    expect((await login(LOGIN_ID, PASSWORD)).status).toBe(200);
  });

  test('blocked attempts are not counted, so a block cannot extend itself', async () => {
    await failTimes(LOGIN_ID, 10);
    ctx.clock.advance(HOUR_MS - 1000);
    expect((await login(LOGIN_ID, WRONG)).status).toBe(429);
    expect(failureRows()).toBe(10);

    ctx.clock.advance(1001);

    expect((await login(LOGIN_ID, PASSWORD)).status).toBe(200);
  });

  test('a successful login does not wipe earlier failures inside the window', async () => {
    await failTimes(LOGIN_ID, 9);
    dataOf(await login(LOGIN_ID, PASSWORD));
    expect(failureRows()).toBe(9);
    await failTimes(LOGIN_ID, 1);

    expect((await login(LOGIN_ID, PASSWORD)).body).toEqual(BLOCKED_BODY);
  });

  test('a password reset clears the failures so the owner gets straight back in', async () => {
    await failTimes(LOGIN_ID, 10);
    expect((await login(LOGIN_ID, PASSWORD)).status).toBe(429);
    const verificationToken = await verify(ctx, SLACK, 'reset');

    dataOf(
      await call(ctx, 'POST', '/auth/password/reset', {
        body: { verificationToken, newPassword: 'brand-new-pw-1' },
      }),
    );

    expect((await login(LOGIN_ID, 'brand-new-pw-1')).status).toBe(200);
    expect(failureRows()).toBe(0);
  });

  test('a reset clears only that account', async () => {
    await signupPersonal(ctx, 'U0000BBBB', 'bystander');
    await failTimes(LOGIN_ID, 3);
    await failTimes('bystander', 10);
    const verificationToken = await verify(ctx, SLACK, 'reset');

    dataOf(
      await call(ctx, 'POST', '/auth/password/reset', {
        body: { verificationToken, newPassword: 'brand-new-pw-1' },
      }),
    );

    expect(failureRows()).toBe(10);
    expect((await login('bystander', PASSWORD)).status).toBe(429);
  });

  test('the key ignores case', async () => {
    await failTimes('DEEKEE_01', 5);
    await failTimes('Deekee_01', 5);

    expect((await login(LOGIN_ID, PASSWORD)).status).toBe(429);
    expect((await login('dEEKEE_01', PASSWORD)).status).toBe(429);
  });

  test('other accounts are unaffected', async () => {
    await signupPersonal(ctx, 'U0000BBBB', 'bystander');
    await failTimes(LOGIN_ID, 10);

    expect((await login('bystander', PASSWORD)).status).toBe(200);
  });

  test('a burst of concurrent guesses cannot get more than ten checked', async () => {
    const results = await Promise.all(Array.from({ length: 30 }, () => login(LOGIN_ID, WRONG)));

    expect(results.filter((r) => r.status === 401)).toHaveLength(10);
    expect(results.filter((r) => r.status === 429)).toHaveLength(20);
    expect(failureRows()).toBe(10);
  });

  test('rows older than the window are pruned when a new failure is written', async () => {
    await failTimes(LOGIN_ID, 4);
    await failTimes(UNKNOWN_ID, 3);
    ctx.clock.advance(HOUR_MS + 1);

    await failTimes(LOGIN_ID, 1);

    expect(failureRows()).toBe(1);
  });
});

describe('no account enumeration through the cap', () => {
  test('an unknown id gets the same bodies as a known one, before and after the cap', async () => {
    const known: unknown[] = [];
    const unknown: unknown[] = [];

    for (let i = 0; i < 12; i += 1) {
      const a = await login(LOGIN_ID, WRONG);
      const b = await login(UNKNOWN_ID, WRONG);
      known.push([a.status, a.body]);
      unknown.push([b.status, b.body]);
    }

    expect(unknown).toEqual(known);
    expect(known.slice(0, 10).map((entry) => (entry as [number])[0])).toEqual(Array(10).fill(401));
    expect(known.slice(10)).toEqual([
      [429, BLOCKED_BODY],
      [429, BLOCKED_BODY],
    ]);
  });

  test('an unknown id still costs one password comparison per unblocked attempt', async () => {
    const verifyPassword = vi.mocked(crypto.verifyPassword);
    verifyPassword.mockClear();

    await failTimes(UNKNOWN_ID, 3);
    await failTimes(LOGIN_ID, 3);

    expect(verifyPassword).toHaveBeenCalledTimes(6);
  });

  test('an id that cannot exist is rejected by validation and never stored', async () => {
    const res = await login('x'.repeat(200), WRONG);

    expect(res.status).toBe(400);
    expect(failureRows()).toBe(0);
  });
});
