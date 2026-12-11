import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import type { SessionResult } from '@deeri/shared';
import { MAX_LOGIN_ID_CHECKS_PER_TOKEN } from '../src/features/verification/service.js';
import { RATE_LIMITS } from '../src/lib/rateLimits.js';
import {
  call,
  createTestApp,
  dataOf,
  errorCodeOf,
  PASSWORD,
  signupPersonal,
  verify,
  type TestContext,
} from './helpers/testApp.js';

const SLACK = 'U0000AAAA';
const MINUTE = 60_000;

let ctx: TestContext;

beforeEach(async () => {
  ctx = await createTestApp();
});
afterEach(async () => {
  await ctx.app.close();
});

const check = (verificationToken: string | undefined, loginId: unknown, on: TestContext = ctx) =>
  call<{ available: boolean }>(on, 'POST', '/auth/login-id/check', {
    body: { ...(verificationToken === undefined ? {} : { verificationToken }), loginId },
  });
const signup = (verificationToken: string, loginId: string) =>
  call<SessionResult>(ctx, 'POST', '/auth/signup', {
    body: { verificationToken, loginId, nickname: '테스터', name: '홍길동', password: PASSWORD },
  });

describe('POST /auth/login-id/check', () => {
  test('a free 아이디 is available, and the token still signs up afterwards', async () => {
    const token = await verify(ctx, SLACK);

    const res = await check(token, 'fresh_name');
    const signedUp = await signup(token, 'fresh_name');

    expect(res.status).toBe(200);
    expect(dataOf(res)).toEqual({ available: true });
    expect(signedUp.status).toBe(200);
    expect(dataOf(signedUp).user.loginId).toBe('fresh_name');
  });

  test('a taken 아이디 is not available, whatever the case and surrounding spaces', async () => {
    await signupPersonal(ctx, 'U0000BBBB', 'Taken_Name');
    const token = await verify(ctx, SLACK);

    const answers = [];
    for (const loginId of ['Taken_Name', 'taken_name', 'TAKEN_NAME', '  taken_name  ']) {
      answers.push(dataOf(await check(token, loginId)));
    }

    expect(answers).toEqual(Array(4).fill({ available: false }));
    expect(dataOf(await check(token, 'taken_name2'))).toEqual({ available: true });
  });

  test('the response carries nothing about the account that holds the ID', async () => {
    const holder = await signupPersonal(ctx, 'U0000BBBB', 'taken_name', '주인닉네임');
    const token = await verify(ctx, SLACK);

    const res = await check(token, 'taken_name');

    expect(res.body).toEqual({ success: true, data: { available: false }, error: null });
    expect(JSON.stringify(res.body)).not.toContain(holder.user.id);
  });

  test('an 아이디 that breaks the signup rules is a validation error, not an answer', async () => {
    const token = await verify(ctx, SLACK);

    for (const loginId of ['ab', 'a'.repeat(21), '한글아이디', 'has space', 42]) {
      expect(errorCodeOf(await check(token, loginId))).toBe('VALIDATION');
    }
  });
});

describe('who may ask', () => {
  test('without a token, with an empty one or a made-up one: no answer either way', async () => {
    await signupPersonal(ctx, 'U0000BBBB', 'taken_name');

    const missing = await check(undefined, 'taken_name');
    const empty = await check('', 'taken_name');
    const madeUpTaken = await check('not-a-real-token', 'taken_name');
    const madeUpFree = await check('not-a-real-token', 'fresh_name');

    expect(errorCodeOf(missing)).toBe('VALIDATION');
    expect(errorCodeOf(empty)).toBe('VALIDATION');
    expect(madeUpTaken.status).toBe(400);
    expect(errorCodeOf(madeUpTaken)).toBe('VERIFICATION_TOKEN_INVALID');
    expect(madeUpFree.body).toEqual(madeUpTaken.body);
  });

  test('a reset-purpose token is rejected', async () => {
    await signupPersonal(ctx, SLACK, 'deekee_01');
    const resetToken = await verify(ctx, SLACK, 'reset');

    const res = await check(resetToken, 'fresh_name');

    expect(errorCodeOf(res)).toBe('VERIFICATION_TOKEN_INVALID');
  });

  test('an expired token is rejected', async () => {
    const token = await verify(ctx, SLACK);
    ctx.clock.advance(15 * MINUTE + 1);

    expect(errorCodeOf(await check(token, 'fresh_name'))).toBe('VERIFICATION_TOKEN_INVALID');
  });

  test('a token already used for signup is rejected', async () => {
    const token = await verify(ctx, SLACK);
    dataOf(await signup(token, 'fresh_name'));

    expect(errorCodeOf(await check(token, 'other_name'))).toBe('VERIFICATION_TOKEN_INVALID');
  });

  test('a session token is not a verification token', async () => {
    const session = await signupPersonal(ctx, SLACK, 'deekee_01');

    expect(errorCodeOf(await check(session.token, 'fresh_name'))).toBe('VERIFICATION_TOKEN_INVALID');
  });
});

describe('per-token cap', () => {
  test(`${MAX_LOGIN_ID_CHECKS_PER_TOKEN} checks per token, then RATE_LIMITED; signup still works`, async () => {
    await signupPersonal(ctx, 'U0000BBBB', 'taken_name');
    const token = await verify(ctx, SLACK);

    const statuses: number[] = [];
    for (let i = 0; i < MAX_LOGIN_ID_CHECKS_PER_TOKEN; i += 1) {
      statuses.push((await check(token, `guess_${i}`)).status);
    }
    const overFree = await check(token, 'fresh_name');
    const overTaken = await check(token, 'taken_name');
    const signedUp = await signup(token, 'fresh_name');

    expect(MAX_LOGIN_ID_CHECKS_PER_TOKEN).toBe(20);
    expect(statuses).toEqual(Array(MAX_LOGIN_ID_CHECKS_PER_TOKEN).fill(200));
    expect(overFree.status).toBe(429);
    expect(errorCodeOf(overFree)).toBe('RATE_LIMITED');
    expect(overTaken.body).toEqual(overFree.body);
    expect(signedUp.status).toBe(200);
  });

  test('the cap is per token: another person is unaffected, and invalid input does not use it up', async () => {
    const mine = await verify(ctx, SLACK);
    const theirs = await verify(ctx, 'U0000BBBB');
    for (let i = 0; i < MAX_LOGIN_ID_CHECKS_PER_TOKEN - 1; i += 1) await check(mine, `guess_${i}`);
    for (let i = 0; i < 5; i += 1) await check(mine, 'ab');

    const lastOfMine = await check(mine, 'fresh_name');
    const overMine = await check(mine, 'fresh_name');
    const firstOfTheirs = await check(theirs, 'fresh_name');

    expect(lastOfMine.status).toBe(200);
    expect(overMine.status).toBe(429);
    expect(firstOfTheirs.status).toBe(200);
  });
});

describe('signup stays the final authority', () => {
  test('check says available, someone else takes the ID, the first signup gets LOGIN_ID_TAKEN', async () => {
    const first = await verify(ctx, SLACK);
    const second = await verify(ctx, 'U0000BBBB');
    const before = dataOf(await check(first, 'Wanted_Name'));

    const winner = await signup(second, 'wanted_name');
    const loser = await signup(first, 'Wanted_Name');
    const after = await check(first, 'Wanted_Name');
    const retry = await signup(first, 'other_name');

    expect(before).toEqual({ available: true });
    expect(winner.status).toBe(200);
    expect(loser.status).toBe(409);
    expect(errorCodeOf(loser)).toBe('LOGIN_ID_TAKEN');
    // 실패한 가입은 토큰을 쓰지 않으므로, 다시 확인하고 다른 아이디로 가입할 수 있다.
    expect(dataOf(after)).toEqual({ available: false });
    expect(retry.status).toBe(200);
  });
});

describe('per-IP limit', () => {
  test('sized for 50 people checking several times each', async () => {
    const limited = await createTestApp({ rateLimit: true });
    const { max } = RATE_LIMITS.loginIdCheck;

    // 토큰이 없어도 IP 한도는 센다. 한 번에 몰아 보내면 플러그인이 전부 429로 돌려주므로 차례로 보낸다.
    const statuses: number[] = [];
    for (let i = 0; i <= max; i += 1) {
      statuses.push((await check('not-a-real-token', 'fresh_name', limited)).status);
    }
    await limited.app.close();

    expect(max).toBeGreaterThanOrEqual(50 * 5);
    expect(statuses.slice(0, max)).toEqual(Array(max).fill(400));
    expect(statuses[max]).toBe(429);
  });
});
