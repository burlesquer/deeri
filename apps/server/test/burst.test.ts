import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import type { SessionResult, TeamDto, UserDto } from '@deeri/shared';
import { RATE_LIMITS } from '../src/lib/rateLimits.js';
import {
  call,
  createTestApp,
  dataOf,
  errorCodeOf,
  PASSWORD,
  teamInvariantViolations,
  verify,
  type CallResult,
  type TestContext,
} from './helpers/testApp.js';

/** 한 사무실(같은 공인 IP)에서 동시에 가입하는 인원 */
const PEOPLE = 50;
const BURST_TIMEOUT_MS = 120_000;

const slackIdOf = (index: number) => `U0BURST${String(index).padStart(3, '0')}`;
const loginIdOf = (index: number) => `burst_${String(index).padStart(3, '0')}`;
const range = (count: number) => Array.from({ length: count }, (_, index) => index);

/** 인증번호 요청 → 확인 → 가입. 시계를 건드리지 않으므로 동시에 여러 개를 돌릴 수 있다. */
async function fullSignup(
  ctx: TestContext,
  slackId: string,
  loginId: string,
): Promise<CallResult<SessionResult>> {
  const requested = await call(ctx, 'POST', '/auth/verification/request', {
    body: { slackId, purpose: 'signup' },
  });
  if (requested.status !== 200) return requested as CallResult<SessionResult>;
  const confirmed = await call<{ verificationToken: string }>(
    ctx,
    'POST',
    '/auth/verification/confirm',
    { body: { slackId, purpose: 'signup', code: ctx.sender.lastCode(slackId) } },
  );
  if (confirmed.status !== 200) return confirmed as unknown as CallResult<SessionResult>;
  return call<SessionResult>(ctx, 'POST', '/auth/signup', {
    body: { verificationToken: dataOf(confirmed).verificationToken, loginId, nickname: '동시가입', name: '홍길동', password: PASSWORD },
  });
}

const signupWith = (ctx: TestContext, verificationToken: string, loginId: string) =>
  call<SessionResult>(ctx, 'POST', '/auth/signup', {
    body: { verificationToken, loginId, nickname: '동시가입', name: '홍길동', password: PASSWORD },
  });
const userCount = (ctx: TestContext) =>
  ctx.db.prepare('SELECT COUNT(*) AS n FROM users').get()?.['n'];

describe('50 people signing up at once from one address (per-IP limits on)', () => {
  let ctx: TestContext;
  let sessions: SessionResult[] = [];

  beforeAll(async () => {
    ctx = await createTestApp({ rateLimit: true });
  });
  afterAll(async () => {
    await ctx.app.close();
  });

  test(
    'all 50 concurrent signups succeed with unique users',
    async () => {
      const results = await Promise.all(
        range(PEOPLE).map((i) => fullSignup(ctx, slackIdOf(i), loginIdOf(i))),
      );

      expect(results.map((r) => r.status)).toEqual(Array(PEOPLE).fill(200));
      sessions = results.map((r) => dataOf(r));
      expect(new Set(sessions.map((s) => s.user.id)).size).toBe(PEOPLE);
      expect(new Set(sessions.map((s) => s.token)).size).toBe(PEOPLE);
      expect(sessions.map((s) => s.user.loginId).sort()).toEqual(range(PEOPLE).map(loginIdOf));
      expect(userCount(ctx)).toBe(PEOPLE);
    },
    BURST_TIMEOUT_MS,
  );

  test(
    'all 50 can then log in at once from the same address',
    async () => {
      const results = await Promise.all(
        range(PEOPLE).map((i) =>
          call<SessionResult>(ctx, 'POST', '/auth/login', {
            body: { loginId: loginIdOf(i), password: PASSWORD },
          }),
        ),
      );

      expect(results.map((r) => r.status)).toEqual(Array(PEOPLE).fill(200));
    },
    BURST_TIMEOUT_MS,
  );

  test('50 concurrent join requests to one team make 50 pending rows, no duplicates', async () => {
    const founder = dataOf(await fullSignup(ctx, slackIdOf(900), loginIdOf(900)));
    const team = dataOf(
      await call<TeamDto>(ctx, 'POST', '/teams/create', {
        token: founder.token,
        body: { department: '테스트본부', name: '동시가입팀' },
      }),
    );
    const join = (session: SessionResult, body: object) =>
      call<UserDto>(ctx, 'POST', '/teams/join', { token: session.token, body });

    // 절반은 id로, 절반은 코드로. 그리고 앞의 다섯 명은 같은 요청을 한 번 더 겹쳐 보낸다.
    const results = await Promise.all([
      ...sessions.map((s, i) => join(s, i % 2 === 0 ? { teamId: team.id } : { teamCode: team.code })),
      ...sessions.slice(0, 5).map((s) => join(s, { teamId: team.id })),
    ]);

    expect(results.map((r) => r.status)).toEqual(Array(PEOPLE + 5).fill(200));
    const rows = ctx.db.prepare('SELECT user_id FROM team_join_requests WHERE team_id = ?').all(team.id);
    expect(rows).toHaveLength(PEOPLE);
    expect(new Set(rows.map((row) => row['user_id'])).size).toBe(PEOPLE);
    const mine = dataOf(await call<TeamDto>(ctx, 'GET', '/teams/mine', { token: founder.token }));
    expect(mine.joinRequests).toHaveLength(PEOPLE);
    expect(mine.members).toHaveLength(1);
    expect(teamInvariantViolations(ctx.db)).toEqual([]);
  });
});

describe('signup races', () => {
  let ctx: TestContext;

  beforeAll(async () => {
    ctx = await createTestApp();
  });
  afterAll(async () => {
    await ctx.app.close();
  });

  const outcomes = (results: CallResult<SessionResult>[]) =>
    results.map((r) => (r.body.success ? 'ok' : errorCodeOf(r))).sort();

  test('two concurrent signups with the same loginId: exactly one wins', async () => {
    const first = await verify(ctx, 'U0RACE0001');
    const second = await verify(ctx, 'U0RACE0002');

    const results = await Promise.all([
      signupWith(ctx, first, 'Same_Login'),
      signupWith(ctx, second, 'same_login'),
    ]);

    expect(outcomes(results)).toEqual(['LOGIN_ID_TAKEN', 'ok']);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(userCount(ctx)).toBe(1);
  });

  test('the loser keeps a usable token and can sign up under another id', async () => {
    const first = await verify(ctx, 'U0RACE0003');
    const second = await verify(ctx, 'U0RACE0004');
    const [a, b] = await Promise.all([
      signupWith(ctx, first, 'contested_id'),
      signupWith(ctx, second, 'contested_id'),
    ]);
    const loserToken = a.body.success ? second : first;
    expect(outcomes([a, b] as CallResult<SessionResult>[])).toEqual(['LOGIN_ID_TAKEN', 'ok']);

    expect((await signupWith(ctx, loserToken, 'second_choice')).status).toBe(200);
  });

  test('two concurrent signups for the same slackId: exactly one wins', async () => {
    const first = await verify(ctx, 'U0RACE0005');
    const second = await verify(ctx, 'U0RACE0005');
    const before = Number(userCount(ctx));

    const results = await Promise.all([
      signupWith(ctx, first, 'same_slack_a'),
      signupWith(ctx, second, 'same_slack_b'),
    ]);

    expect(outcomes(results)).toEqual(['SLACK_ID_TAKEN', 'ok']);
    expect(Number(userCount(ctx))).toBe(before + 1);
  });

  test('the same verification token used twice at once creates one user', async () => {
    const token = await verify(ctx, 'U0RACE0006');
    const before = Number(userCount(ctx));

    const results = await Promise.all([
      signupWith(ctx, token, 'double_tap_a'),
      signupWith(ctx, token, 'double_tap_b'),
    ]);

    expect(outcomes(results)).toEqual(['VERIFICATION_TOKEN_INVALID', 'ok']);
    expect(Number(userCount(ctx))).toBe(before + 1);
  });

  test('two concurrent code requests for one slackId send one code', async () => {
    ctx.clock.advance(31_000);
    const request = () =>
      call(ctx, 'POST', '/auth/verification/request', {
        body: { slackId: 'U0RACE0007', purpose: 'signup' },
      });

    const results = await Promise.all([request(), request()]);

    expect(results.map((r) => r.status).sort()).toEqual([200, 429]);
    expect(ctx.sender.sent.filter((m) => m.slackId === 'U0RACE0007')).toHaveLength(1);
  });
});

describe('limits with the per-IP numbers raised', () => {
  const HOUR_MESSAGE = /1시간/;
  let ctx: TestContext;

  const request = (slackId: string) =>
    call(ctx, 'POST', '/auth/verification/request', { body: { slackId, purpose: 'signup' } });

  test('the signup path is sized for 50 people with retries in one 10-minute window', () => {
    const TEN_MINUTES = 10 * 60 * 1000;
    expect(RATE_LIMITS.verificationRequest).toEqual({ max: PEOPLE * 4, timeWindow: TEN_MINUTES });
    expect(RATE_LIMITS.verificationConfirm).toEqual({ max: PEOPLE * 8, timeWindow: TEN_MINUTES });
    expect(RATE_LIMITS.signup).toEqual({ max: PEOPLE * 3, timeWindow: TEN_MINUTES });
    expect(RATE_LIMITS.login).toEqual({ max: PEOPLE * 4, timeWindow: TEN_MINUTES });
    expect(RATE_LIMITS.passwordReset).toEqual({ max: 10, timeWindow: TEN_MINUTES });
  });

  test('one slackId is still throttled to one request per 30 s and 5 per hour', async () => {
    ctx = await createTestApp({ rateLimit: true });
    const statuses: number[] = [];

    statuses.push((await request('U0LIMIT001')).status);
    const tooSoon = await request('U0LIMIT001');
    for (let i = 0; i < 4; i += 1) {
      ctx.clock.advance(31_000);
      statuses.push((await request('U0LIMIT001')).status);
    }
    ctx.clock.advance(31_000);
    const sixth = await request('U0LIMIT001');
    const someoneElse = await request('U0LIMIT002');
    await ctx.app.close();

    expect(statuses).toEqual([200, 200, 200, 200, 200]);
    expect(tooSoon.status).toBe(429);
    expect(sixth.status).toBe(429);
    expect(sixth.body.error?.message).toMatch(HOUR_MESSAGE);
    expect(someoneElse.status).toBe(200); // IP 한도가 아니라 slackId 한도에 걸린 것이다.
  });

  test('one slackId is still capped at 10 failed confirms per hour', async () => {
    ctx = await createTestApp({ rateLimit: true });
    dataOf(await request('U0LIMIT003'));
    const confirm = (slackId: string, code: string) =>
      call(ctx, 'POST', '/auth/verification/confirm', {
        body: { slackId, purpose: 'signup', code },
      });
    const wrong = ctx.sender.lastCode('U0LIMIT003') === '000000' ? '111111' : '000000';

    const failures: number[] = [];
    for (let i = 0; i < 10; i += 1) failures.push((await confirm('U0LIMIT003', wrong)).status);
    const eleventh = await confirm('U0LIMIT003', ctx.sender.lastCode('U0LIMIT003'));
    dataOf(await request('U0LIMIT004'));
    const someoneElse = await confirm('U0LIMIT004', ctx.sender.lastCode('U0LIMIT004'));
    await ctx.app.close();

    expect(failures).toEqual(Array(10).fill(400));
    expect(eleventh.status).toBe(429);
    expect(eleventh.body.error?.message).toMatch(HOUR_MESSAGE);
    expect(someoneElse.status).toBe(200);
  });
});
