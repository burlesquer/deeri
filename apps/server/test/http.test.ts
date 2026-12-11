import { afterEach, describe, expect, test } from 'vitest';
import { RATE_LIMITS } from '../src/lib/rateLimits.js';
import { call, createTestApp, errorCodeOf, type TestContext } from './helpers/testApp.js';

let ctx: TestContext;
afterEach(async () => {
  await ctx.app.close();
});

const HANGUL = /[가-힣]/;

describe('envelope', () => {
  test('validation errors use the envelope with a Korean message', async () => {
    ctx = await createTestApp();

    const res = await call(ctx, 'POST', '/auth/verification/request', {
      body: { slackId: 'not-a-slack-id', purpose: 'signup' },
    });

    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      success: false,
      data: null,
      error: { code: 'VALIDATION', message: 'Slack 멤버 아이디 형식이 아닙니다. (예: U012AB3CD)' },
    });
  });

  test('schema failures without a Korean message fall back to a generic Korean one', async () => {
    ctx = await createTestApp();

    const res = await call(ctx, 'POST', '/auth/verification/request', { body: { slackId: 5 } });

    expect(errorCodeOf(res)).toBe('VALIDATION');
    expect(res.body.success ? '' : res.body.error.message).toMatch(HANGUL);
  });

  test('malformed JSON is a VALIDATION error', async () => {
    ctx = await createTestApp();

    const res = await ctx.app.inject({
      method: 'POST',
      url: '/auth/login',
      headers: { 'content-type': 'application/json' },
      payload: '{"loginId":',
    });

    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ success: false, data: null, error: { code: 'VALIDATION' } });
  });

  test('bodies over the limit are rejected', async () => {
    ctx = await createTestApp();

    const res = await ctx.app.inject({
      method: 'POST',
      url: '/auth/login',
      headers: { 'content-type': 'application/json' },
      payload: JSON.stringify({ loginId: 'a'.repeat(40_000), password: 'x' }),
    });

    expect(res.statusCode).toBe(413);
    expect(res.json()).toMatchObject({ success: false, error: { code: 'VALIDATION' } });
  });

  test('an empty JSON body on a bodiless route is accepted', async () => {
    ctx = await createTestApp();

    const res = await ctx.app.inject({
      method: 'POST',
      url: '/auth/logout',
      headers: { 'content-type': 'application/json' },
    });

    expect(res.statusCode).toBe(401);
  });

  test('unknown routes return a NOT_FOUND envelope', async () => {
    ctx = await createTestApp();

    const res = await call(ctx, 'GET', '/nope');

    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      success: false,
      data: null,
      error: { code: 'NOT_FOUND', message: expect.stringMatching(HANGUL) },
    });
  });

  test('unexpected errors return a generic INTERNAL envelope without details', async () => {
    ctx = await createTestApp();
    ctx.app.get('/boom', () => {
      throw new Error('secret database detail');
    });

    const res = await call(ctx, 'GET', '/boom');

    expect(res.status).toBe(500);
    expect(errorCodeOf(res)).toBe('INTERNAL');
    expect(JSON.stringify(res.body)).not.toContain('secret database detail');
  });
});

describe('rate limiting', () => {
  test(
    'login is limited per IP with a RATE_LIMITED envelope',
    async () => {
      ctx = await createTestApp({ rateLimit: true });
      // 계정별 실패 한도에 먼저 걸리지 않도록 매번 다른 아이디를 쓴다.
      let attempts = 0;
      const attempt = () => {
        attempts += 1;
        return call(ctx, 'POST', '/auth/login', {
          body: { loginId: `nobody_${String(attempts).padStart(4, '0')}`, password: 'whatever' },
        });
      };
      const { max } = RATE_LIMITS.login;

      // 한도 안의 요청은 50개씩 묶어 보낸다. (하나씩 보내면 해시 계산 때문에 너무 오래 걸린다.)
      const BATCH = 50;
      const allowed: number[] = [];
      for (let sent = 0; sent < max; sent += BATCH) {
        const batch = await Promise.all(Array.from({ length: Math.min(BATCH, max - sent) }, attempt));
        allowed.push(...batch.map((r) => r.status));
      }
      const blocked = await attempt();

      expect(allowed).toEqual(Array(max).fill(401));
      expect(blocked.status).toBe(429);
      expect(blocked.body).toEqual({
        success: false,
        data: null,
        error: { code: 'RATE_LIMITED', message: expect.stringMatching(HANGUL) },
      });
    },
    120_000,
  );

  test('verification requests are limited per IP once the whole office has had its retries', async () => {
    ctx = await createTestApp({ rateLimit: true });
    const { max } = RATE_LIMITS.verificationRequest;
    const statuses: number[] = [];

    for (let i = 0; i <= max; i += 1) {
      const res = await call(ctx, 'POST', '/auth/verification/request', {
        body: { slackId: `U0000RL${String(i).padStart(3, '0')}`, purpose: 'signup' },
      });
      statuses.push(res.status);
    }

    expect(statuses.slice(0, max)).toEqual(Array(max).fill(200));
    expect(statuses[max]).toBe(429);
  });
});

describe('health and proxy', () => {
  test('GET /health answers without a session', async () => {
    ctx = await createTestApp();

    const res = await call(ctx, 'GET', '/health');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, data: { status: 'ok' }, error: null });
  });

  test('ignores X-Forwarded-For unless the proxy is trusted', async () => {
    ctx = await createTestApp();
    ctx.app.get('/_ip', (request) => request.ip);

    const res = await ctx.app.inject({ url: '/_ip', headers: { 'x-forwarded-for': '203.0.113.7' } });

    expect(res.body).not.toBe('203.0.113.7');
  });

  test('reads the client address from X-Forwarded-For when the proxy is trusted', async () => {
    ctx = await createTestApp({ trustProxy: true });
    ctx.app.get('/_ip', (request) => request.ip);

    const res = await ctx.app.inject({ url: '/_ip', headers: { 'x-forwarded-for': '203.0.113.7' } });

    expect(res.body).toBe('203.0.113.7');
  });

  test('trusts only the address the proxy itself added, not ones the client wrote', async () => {
    ctx = await createTestApp({ trustProxy: true });
    ctx.app.get('/_ip', (request) => request.ip);

    const res = await ctx.app.inject({
      url: '/_ip',
      headers: { 'x-forwarded-for': '198.51.100.9, 203.0.113.7' },
    });

    expect(res.body).toBe('203.0.113.7');
  });
});
