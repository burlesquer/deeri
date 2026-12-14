import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { DEFAULT_CHARACTER, type SessionResult, type UserDto } from '@deeri/shared';
import {
  call,
  createTestApp,
  dataOf,
  errorCodeOf,
  PASSWORD,
  signupPersonal,
  verify,
  type TestContext,
  realNameFor,
} from './helpers/testApp.js';

const SLACK = 'U0000AAAA';
const DAY = 24 * 60 * 60 * 1000;

let ctx: TestContext;
beforeEach(async () => {
  ctx = await createTestApp();
});
afterEach(async () => {
  await ctx.app.close();
});

const login = (loginId: string, password: string) =>
  call<SessionResult>(ctx, 'POST', '/auth/login', { body: { loginId, password } });

const signup = (verificationToken: string, loginId: string, extra: object = {}) =>
  call<SessionResult>(ctx, 'POST', '/auth/signup', {
    body: { verificationToken, loginId, nickname: '테스터', name: '홍길동', password: PASSWORD, ...extra },
  });

describe('signup → login → /me', () => {
  test('full flow works and never exposes the password', async () => {
    const signedUp = await signupPersonal(ctx, SLACK, 'Deekee_01');

    const loggedIn = dataOf(await login('Deekee_01', PASSWORD));
    const me = await call<UserDto>(ctx, 'GET', '/me', { token: loggedIn.token });

    expect(signedUp.user).toEqual({
      id: expect.any(String),
      loginId: 'Deekee_01',
      nickname: 'Deekee_01',
      name: realNameFor('Deekee_01'),
      slackId: SLACK,
      character: DEFAULT_CHARACTER,
      team: null,
      pendingJoin: null,
      operator: false,
    });
    expect(loggedIn.token).not.toBe(signedUp.token);
    expect(me.status).toBe(200);
    expect(dataOf(me)).toEqual(signedUp.user);
    expect(JSON.stringify(me.body)).not.toContain('password');
  });

  test('signup stores a chosen character', async () => {
    const verificationToken = await verify(ctx, SLACK);
    const character = { body: 2, hat: 3, face: 1, neck: 2 };

    const res = await signup(verificationToken, 'robot_fan', { character });

    expect(dataOf(res).user.character).toEqual(character);
  });

  test('login 아이디 is case-insensitive at login', async () => {
    await signupPersonal(ctx, SLACK, 'Deekee_01');

    expect((await login('deekee_01', PASSWORD)).status).toBe(200);
  });
});

describe('signup and teams', () => {
  test('signup ignores a teamCode: nobody gets a team by signing up', async () => {
    const verificationToken = await verify(ctx, SLACK);

    const res = await signup(verificationToken, 'deekee_01', { teamCode: 'ABCDEF' });

    expect(res.status).toBe(200);
    expect(dataOf(res).user.team).toBeNull();
  });

  test('the removed POST /teams/issue is gone', async () => {
    const verificationToken = await verify(ctx, SLACK);

    const res = await call(ctx, 'POST', '/teams/issue', {
      body: { verificationToken, name: '디자인팀' },
    });

    expect(res.status).toBe(404);
    expect(errorCodeOf(res)).toBe('NOT_FOUND');
  });
});

describe('signup conflicts', () => {
  test('duplicate loginId is rejected case-insensitively', async () => {
    await signupPersonal(ctx, SLACK, 'Deekee_01');
    const verificationToken = await verify(ctx, 'U0000BBBB');

    const res = await signup(verificationToken, 'DEEKEE_01');

    expect(res.status).toBe(409);
    expect(errorCodeOf(res)).toBe('LOGIN_ID_TAKEN');
  });

  test('a slackId can only own one account even with two valid tokens', async () => {
    const first = await verify(ctx, SLACK);
    const second = await verify(ctx, SLACK);
    expect((await signup(first, 'first_user')).status).toBe(200);

    const res = await signup(second, 'second_user');

    expect(res.status).toBe(409);
    expect(errorCodeOf(res)).toBe('SLACK_ID_TAKEN');
  });
});

describe('POST /auth/login', () => {
  test('wrong password and unknown 아이디 give the identical error', async () => {
    await signupPersonal(ctx, SLACK, 'deekee_01');

    const wrongPassword = await login('deekee_01', 'wrong-password');
    const unknownId = await login('nobody_here', 'wrong-password');

    expect(wrongPassword.status).toBe(401);
    expect(errorCodeOf(wrongPassword)).toBe('INVALID_CREDENTIALS');
    expect(unknownId.status).toBe(401);
    expect(unknownId.body).toEqual(wrongPassword.body);
  });
});

describe('sessions', () => {
  test('logout deletes only that session', async () => {
    const signedUp = await signupPersonal(ctx, SLACK, 'deekee_01');
    const other = dataOf(await login('deekee_01', PASSWORD));

    const out = await call(ctx, 'POST', '/auth/logout', { token: signedUp.token });

    expect(dataOf(out)).toEqual({ ok: true });
    expect((await call(ctx, 'GET', '/me', { token: signedUp.token })).status).toBe(401);
    expect((await call(ctx, 'GET', '/me', { token: other.token })).status).toBe(200);
  });

  test('a session expires after 30 days', async () => {
    const { token } = await signupPersonal(ctx, SLACK, 'deekee_01');
    ctx.clock.advance(30 * DAY - 1000);
    expect((await call(ctx, 'GET', '/me', { token })).status).toBe(200);

    ctx.clock.advance(2000);

    expect((await call(ctx, 'GET', '/me', { token })).status).toBe(401);
  });

  test.each([
    ['GET', '/me'],
    ['PUT', '/me/character'],
    ['POST', '/auth/logout'],
    ['GET', '/teams/mine'],
    ['POST', '/teams/mine/transfer'],
  ] as const)('%s %s requires a bearer token', async (method, url) => {
    const none = await call(ctx, method, url);
    const bogus = await call(ctx, method, url, { token: 'bogus-token' });

    expect(none.status).toBe(401);
    expect(none.body).toEqual({
      success: false,
      data: null,
      error: { code: 'UNAUTHORIZED', message: expect.any(String) },
    });
    expect(bogus.status).toBe(401);
  });

  test('a non-Bearer authorization header is rejected', async () => {
    const { token } = await signupPersonal(ctx, SLACK, 'deekee_01');

    const res = await ctx.app.inject({
      method: 'GET',
      url: '/me',
      headers: { authorization: `Basic ${token}` },
    });

    expect(res.statusCode).toBe(401);
  });
});

describe('POST /auth/password/reset', () => {
  test('sets the new password, rejects the old one and kills old sessions', async () => {
    const before = await signupPersonal(ctx, SLACK, 'deekee_01');
    const resetToken = await verify(ctx, SLACK, 'reset');

    const reset = await call(ctx, 'POST', '/auth/password/reset', {
      body: { verificationToken: resetToken, newPassword: 'brand-new-pw-1' },
    });

    expect(dataOf(reset)).toEqual({ ok: true });
    expect((await call(ctx, 'GET', '/me', { token: before.token })).status).toBe(401);
    expect(errorCodeOf(await login('deekee_01', PASSWORD))).toBe('INVALID_CREDENTIALS');
    expect((await login('deekee_01', 'brand-new-pw-1')).status).toBe(200);
  });

  test('resetting one account leaves other users signed in', async () => {
    await signupPersonal(ctx, SLACK, 'deekee_01');
    const bystander = await signupPersonal(ctx, 'U0000BBBB', 'bystander');
    const resetToken = await verify(ctx, SLACK, 'reset');

    dataOf(
      await call(ctx, 'POST', '/auth/password/reset', {
        body: { verificationToken: resetToken, newPassword: 'brand-new-pw-1' },
      }),
    );

    expect((await call(ctx, 'GET', '/me', { token: bystander.token })).status).toBe(200);
    expect((await login('bystander', PASSWORD)).status).toBe(200);
  });

  test('the reset token is single-use', async () => {
    await signupPersonal(ctx, SLACK, 'deekee_01');
    const resetToken = await verify(ctx, SLACK, 'reset');
    const reset = (newPassword: string) =>
      call(ctx, 'POST', '/auth/password/reset', {
        body: { verificationToken: resetToken, newPassword },
      });
    dataOf(await reset('brand-new-pw-1'));

    const again = await reset('another-new-pw-2');

    expect(errorCodeOf(again)).toBe('VERIFICATION_TOKEN_INVALID');
    expect((await login('deekee_01', 'brand-new-pw-1')).status).toBe(200);
  });

  test('a code for an unknown slackId can never be confirmed', async () => {
    dataOf(
      await call(ctx, 'POST', '/auth/verification/request', {
        body: { slackId: 'U0000ZZZZ', purpose: 'reset' },
      }),
    );

    const res = await call(ctx, 'POST', '/auth/verification/confirm', {
      body: { slackId: 'U0000ZZZZ', purpose: 'reset', code: '123456' },
    });

    expect(errorCodeOf(res)).toBe('VERIFICATION_INVALID');
  });
});

describe('PUT /me/character', () => {
  test('updates the character', async () => {
    const { token } = await signupPersonal(ctx, SLACK, 'deekee_01');
    const character = { body: 5, hat: 1, face: 2, neck: 0 };

    const res = await call<UserDto>(ctx, 'PUT', '/me/character', { token, body: { character } });
    const me = await call<UserDto>(ctx, 'GET', '/me', { token });

    expect(dataOf(res).character).toEqual(character);
    expect(dataOf(me).character).toEqual(character);
  });

  test('rejects an out-of-range part index', async () => {
    const { token } = await signupPersonal(ctx, SLACK, 'deekee_01');

    const res = await call(ctx, 'PUT', '/me/character', {
      token,
      body: { character: { body: 99, hat: 0, face: 0, neck: 0 } },
    });

    expect(res.status).toBe(400);
    expect(errorCodeOf(res)).toBe('VALIDATION');
  });
});
