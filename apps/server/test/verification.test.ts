import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import type { VerificationConfirmResult, VerificationRequestResult } from '@deeri/shared';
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

const request = (slackId: string, purpose: string) =>
  call<VerificationRequestResult>(ctx, 'POST', '/auth/verification/request', {
    body: { slackId, purpose },
  });
const confirm = (slackId: string, purpose: string, code: string) =>
  call<VerificationConfirmResult>(ctx, 'POST', '/auth/verification/confirm', {
    body: { slackId, purpose, code },
  });
const wrongCodeFor = (code: string) => (code === '000000' ? '000001' : '000000');

describe('POST /auth/verification/request', () => {
  test('sends a 6-digit code to the slack member and does not leak it', async () => {
    const res = await request(SLACK, 'signup');

    expect(res.status).toBe(200);
    expect(dataOf(res)).toEqual({ expiresInSeconds: 300 });
    expect(ctx.sender.sent).toHaveLength(1);
    expect(ctx.sender.sent[0]).toMatchObject({ slackId: SLACK, purpose: 'signup' });
    expect(ctx.sender.lastCode(SLACK)).toMatch(/^\d{6}$/);
  });

  test('rejects signup verification for a slackId that already has an account', async () => {
    await signupPersonal(ctx, SLACK, 'first_user');
    ctx.clock.advance(MINUTE);

    const res = await request(SLACK, 'signup');

    expect(res.status).toBe(409);
    expect(errorCodeOf(res)).toBe('SLACK_ID_TAKEN');
  });

  test('reset for an unknown slackId returns success and sends nothing', async () => {
    const res = await request('U0000ZZZZ', 'reset');

    expect(res.status).toBe(200);
    expect(dataOf(res)).toEqual({ expiresInSeconds: 300 });
    expect(ctx.sender.sent).toHaveLength(0);
  });

  test('throttles repeated requests for the same slackId within 30 seconds', async () => {
    dataOf(await request(SLACK, 'signup'));
    ctx.clock.advance(10_000);

    const tooSoon = await request(SLACK, 'signup');
    ctx.clock.advance(21_000);
    const later = await request(SLACK, 'signup');

    expect(tooSoon.status).toBe(429);
    expect(errorCodeOf(tooSoon)).toBe('RATE_LIMITED');
    expect(later.status).toBe(200);
  });

  test('throttles unknown-slackId reset requests the same way (no enumeration)', async () => {
    dataOf(await request('U0000ZZZZ', 'reset'));

    const again = await request('U0000ZZZZ', 'reset');

    expect(again.status).toBe(429);
  });

  test('returns SLACK_SEND_FAILED when the sender fails and allows an immediate retry', async () => {
    ctx.sender.failNext = true;

    const failed = await request(SLACK, 'signup');
    const retried = await request(SLACK, 'signup');

    expect(failed.status).toBe(502);
    expect(errorCodeOf(failed)).toBe('SLACK_SEND_FAILED');
    expect(retried.status).toBe(200);
  });

  test('failed sends cost nothing: no 30 s wait and no hourly budget used', async () => {
    for (let i = 0; i < 7; i += 1) {
      ctx.sender.failNext = true;
      expect(errorCodeOf(await request(SLACK, 'signup'))).toBe('SLACK_SEND_FAILED');
    }

    const statuses: number[] = [(await request(SLACK, 'signup')).status];
    for (let i = 0; i < 4; i += 1) {
      ctx.clock.advance(31_000);
      statuses.push((await request(SLACK, 'signup')).status);
    }
    ctx.clock.advance(31_000);
    const sixthSuccess = await request(SLACK, 'signup');

    expect(statuses).toEqual([200, 200, 200, 200, 200]);
    expect(sixthSuccess.status).toBe(429);
  });

  test('a failed send leaves no code behind to confirm', async () => {
    ctx.sender.failNext = true;
    await request(SLACK, 'signup');

    const res = await call(ctx, 'POST', '/auth/verification/confirm', {
      body: { slackId: SLACK, purpose: 'signup', code: '123456' },
    });

    expect(errorCodeOf(res)).toBe('VERIFICATION_INVALID');
  });

  test('a new request invalidates the previous unconfirmed code', async () => {
    dataOf(await request(SLACK, 'signup'));
    const firstCode = ctx.sender.lastCode(SLACK);
    ctx.clock.advance(31_000);
    dataOf(await request(SLACK, 'signup'));
    const secondCode = ctx.sender.lastCode(SLACK);

    if (firstCode !== secondCode) {
      expect(errorCodeOf(await confirm(SLACK, 'signup', firstCode))).toBe('VERIFICATION_INVALID');
    }
    expect((await confirm(SLACK, 'signup', secondCode)).status).toBe(200);
  });
});

describe('POST /auth/verification/confirm', () => {
  test('returns a verification token for the right code', async () => {
    dataOf(await request(SLACK, 'signup'));

    const res = await confirm(SLACK, 'signup', ctx.sender.lastCode(SLACK));

    expect(res.status).toBe(200);
    expect(dataOf(res).expiresInSeconds).toBe(900);
    expect(dataOf(res).verificationToken.length).toBeGreaterThanOrEqual(43);
  });

  test('a code cannot be confirmed twice', async () => {
    dataOf(await request(SLACK, 'signup'));
    const code = ctx.sender.lastCode(SLACK);
    dataOf(await confirm(SLACK, 'signup', code));

    const second = await confirm(SLACK, 'signup', code);

    expect(errorCodeOf(second)).toBe('VERIFICATION_INVALID');
  });

  test('five wrong attempts kill the code even for the right code afterwards', async () => {
    dataOf(await request(SLACK, 'signup'));
    const code = ctx.sender.lastCode(SLACK);

    for (let i = 0; i < 5; i += 1) {
      const wrong = await confirm(SLACK, 'signup', wrongCodeFor(code));
      expect(wrong.status).toBe(400);
      expect(errorCodeOf(wrong)).toBe('VERIFICATION_INVALID');
    }
    const afterDead = await confirm(SLACK, 'signup', code);

    expect(errorCodeOf(afterDead)).toBe('VERIFICATION_INVALID');
  });

  test('four wrong attempts still leave the code usable', async () => {
    dataOf(await request(SLACK, 'signup'));
    const code = ctx.sender.lastCode(SLACK);
    for (let i = 0; i < 4; i += 1) await confirm(SLACK, 'signup', wrongCodeFor(code));

    expect((await confirm(SLACK, 'signup', code)).status).toBe(200);
  });

  test('an expired code is rejected with VERIFICATION_EXPIRED', async () => {
    dataOf(await request(SLACK, 'signup'));
    const code = ctx.sender.lastCode(SLACK);
    ctx.clock.advance(5 * MINUTE + 1);

    const res = await confirm(SLACK, 'signup', code);

    expect(res.status).toBe(400);
    expect(errorCodeOf(res)).toBe('VERIFICATION_EXPIRED');
  });

  test('a code is bound to its purpose', async () => {
    await signupPersonal(ctx, SLACK, 'first_user');
    ctx.clock.advance(MINUTE);
    dataOf(await request(SLACK, 'reset'));

    const res = await confirm(SLACK, 'signup', ctx.sender.lastCode(SLACK));

    expect(errorCodeOf(res)).toBe('VERIFICATION_INVALID');
  });

  test('confirming without any request fails', async () => {
    expect(errorCodeOf(await confirm(SLACK, 'signup', '123456'))).toBe('VERIFICATION_INVALID');
  });
});

describe('limits that survive re-requests', () => {
  const HOUR = 60 * MINUTE;
  const THROTTLE = 31_000;

  /** 코드를 새로 받아 틀린 번호를 count번 넣는다. */
  const failConfirms = async (slackId: string, purpose: string, count: number) => {
    dataOf(await request(slackId, purpose));
    const statuses: number[] = [];
    for (let i = 0; i < count; i += 1) {
      statuses.push((await confirm(slackId, purpose, '000000')).status);
    }
    ctx.clock.advance(THROTTLE);
    return statuses;
  };

  test('a new code does not reset the failed-confirm budget (10 per hour)', async () => {
    await signupPersonal(ctx, SLACK, 'first_user');
    ctx.clock.advance(HOUR);
    const wrongOnce = async () => {
      const code = ctx.sender.lastCode(SLACK);
      return confirm(SLACK, 'reset', wrongCodeFor(code));
    };
    for (let round = 0; round < 2; round += 1) {
      dataOf(await request(SLACK, 'reset'));
      for (let i = 0; i < 5; i += 1) expect((await wrongOnce()).status).toBe(400);
      ctx.clock.advance(THROTTLE);
    }
    dataOf(await request(SLACK, 'reset'));

    const blocked = await confirm(SLACK, 'reset', ctx.sender.lastCode(SLACK));

    expect(blocked.status).toBe(429);
    expect(errorCodeOf(blocked)).toBe('RATE_LIMITED');
  });

  test('the failed-confirm budget comes back after the hour passes', async () => {
    expect(await failConfirms(SLACK, 'signup', 5)).toEqual(Array(5).fill(400));
    expect(await failConfirms(SLACK, 'signup', 5)).toEqual(Array(5).fill(400));
    ctx.clock.advance(HOUR);
    dataOf(await request(SLACK, 'signup'));

    const res = await confirm(SLACK, 'signup', ctx.sender.lastCode(SLACK));

    expect(res.status).toBe(200);
  });

  test('the failed-confirm budget is per purpose', async () => {
    await failConfirms(SLACK, 'reset', 10);
    expect((await confirm(SLACK, 'reset', '000000')).status).toBe(429);
    dataOf(await request(SLACK, 'signup'));

    const res = await confirm(SLACK, 'signup', ctx.sender.lastCode(SLACK));

    expect(res.status).toBe(200);
  });

  test('requests are capped at 5 per hour per slackId', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 6; i += 1) {
      statuses.push((await request(SLACK, 'signup')).status);
      ctx.clock.advance(THROTTLE);
    }
    ctx.clock.advance(HOUR);
    const afterWindow = await request(SLACK, 'signup');

    expect(statuses).toEqual([200, 200, 200, 200, 200, 429]);
    expect(ctx.sender.sent).toHaveLength(6);
    expect(afterWindow.status).toBe(200);
  });

  test('an unknown slackId hits exactly the same limits as a known one', async () => {
    const UNKNOWN = 'U0000ZZZZ';
    await signupPersonal(ctx, SLACK, 'first_user');
    ctx.clock.advance(HOUR);

    const run = async (slackId: string) => {
      const requests: number[] = [];
      const confirms: number[] = [];
      for (let i = 0; i < 6; i += 1) {
        requests.push((await request(slackId, 'reset')).status);
        for (let j = 0; j < 3; j += 1) {
          confirms.push((await confirm(slackId, 'reset', '000000')).status);
        }
        ctx.clock.advance(THROTTLE);
      }
      return { requests, confirms };
    };
    // 실제 코드가 우연히 000000이면 비교가 깨지므로 그 경우만 건너뛴다.
    const known = await run(SLACK);
    const unknown = await run(UNKNOWN);

    if (!ctx.sender.sent.some((m) => m.code === '000000')) {
      expect(unknown).toEqual(known);
    }
    expect(unknown.requests).toEqual([200, 200, 200, 200, 200, 429]);
    expect(unknown.confirms.slice(0, 10)).toEqual(Array(10).fill(400));
    expect(unknown.confirms.slice(10)).toEqual(Array(8).fill(429));
  });
});

describe('verification token', () => {
  const signup = (verificationToken: string, loginId: string) =>
    call(ctx, 'POST', '/auth/signup', {
      body: { verificationToken, loginId, nickname: '테스터', name: '홍길동', password: PASSWORD },
    });

  test('is single-use for signup', async () => {
    const token = await verify(ctx, SLACK);
    expect((await signup(token, 'first_user')).status).toBe(200);

    const reused = await signup(token, 'second_user');

    expect(reused.status).toBe(400);
    expect(errorCodeOf(reused)).toBe('VERIFICATION_TOKEN_INVALID');
  });

  test('expires after 15 minutes', async () => {
    const token = await verify(ctx, SLACK);
    ctx.clock.advance(15 * MINUTE + 1);

    expect(errorCodeOf(await signup(token, 'first_user'))).toBe('VERIFICATION_TOKEN_INVALID');
  });

  test('a reset token cannot be used for signup', async () => {
    await signupPersonal(ctx, SLACK, 'first_user');
    const resetToken = await verify(ctx, SLACK, 'reset');

    const asSignup = await signup(resetToken, 'second_user');

    expect(errorCodeOf(asSignup)).toBe('VERIFICATION_TOKEN_INVALID');
  });

  test('a signup token cannot be used for password reset', async () => {
    const token = await verify(ctx, SLACK);

    const res = await call(ctx, 'POST', '/auth/password/reset', {
      body: { verificationToken: token, newPassword: 'brand-new-pw-1' },
    });

    expect(errorCodeOf(res)).toBe('VERIFICATION_TOKEN_INVALID');
  });

  test('a failed signup does not consume the token', async () => {
    await signupPersonal(ctx, 'U0000BBBB', 'taken_id');
    const token = await verify(ctx, SLACK);
    expect(errorCodeOf(await signup(token, 'taken_id'))).toBe('LOGIN_ID_TAKEN');

    expect((await signup(token, 'free_id')).status).toBe(200);
  });

  test('a garbage token is rejected', async () => {
    expect(errorCodeOf(await signup('not-a-token', 'first_user'))).toBe(
      'VERIFICATION_TOKEN_INVALID',
    );
  });
});
