import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import type { SessionResult, TeamDto, UserDto } from '@deeri/shared';
import {
  call,
  createTeamWithAdmin,
  createTestApp,
  dataOf,
  errorCodeOf,
  PASSWORD,
  signupAndJoin,
  signupPersonal,
  teamInvariantViolations,
  verify,
  type TestContext,
} from './helpers/testApp.js';

const SLACK = 'U0000AAAA';
const LOGIN_ID = 'deekee_01';
const WRONG = 'not-the-password';
const NEW_PASSWORD = 'brand-new-pw-1';
const LOGIN_CAP_MESSAGE =
  '로그인 시도가 너무 많습니다. 잠시 후 다시 시도하거나 비밀번호를 초기화해 주세요.';

let ctx: TestContext;
let me: SessionResult;

beforeEach(async () => {
  ctx = await createTestApp();
  me = await signupPersonal(ctx, SLACK, LOGIN_ID, '디키');
});
afterEach(async () => {
  expect(teamInvariantViolations(ctx.db)).toEqual([]);
  await ctx.app.close();
});

const put = <T = UserDto>(url: string, token: string | undefined, body: object) =>
  call<T>(ctx, 'PUT', url, { ...(token ? { token } : {}), body });
const post = <T = unknown>(url: string, token: string | undefined, body: object = {}) =>
  call<T>(ctx, 'POST', url, { ...(token ? { token } : {}), body });
const login = (loginId: string, password: string) =>
  call<SessionResult>(ctx, 'POST', '/auth/login', { body: { loginId, password } });
const whoAmI = (token: string) => call<UserDto>(ctx, 'GET', '/me', { token });
const mine = async (token: string) =>
  dataOf(await call<TeamDto>(ctx, 'GET', '/teams/mine', { token }));
const changePassword = (token: string, currentPassword: string, newPassword = NEW_PASSWORD) =>
  put<{ ok: true }>('/me/password', token, { currentPassword, newPassword });
const deleteAccount = (token: string, body: object = { currentPassword: PASSWORD }) =>
  post<{ ok: true }>('/me/delete', token, body);
const rowCount = (sql: string, ...params: string[]) =>
  Number(ctx.db.prepare(`SELECT COUNT(*) AS n FROM ${sql}`).get(...params)?.['n']);

describe('nickname', () => {
  const signupWith = async (slackId: string, loginId: string, nickname?: string) =>
    call<SessionResult>(ctx, 'POST', '/auth/signup', {
      body: {
        verificationToken: await verify(ctx, slackId),
        loginId,
        name: '홍길동',
        password: PASSWORD,
        ...(nickname === undefined ? {} : { nickname }),
      },
    });

  test('is required at signup and comes back in UserDto, trimmed', async () => {
    const missing = await signupWith('U0000BBBB', 'no_nickname');
    const given = await signupWith('U0000CCCC', 'has_nickname', '  새 친구  ');

    expect(errorCodeOf(missing)).toBe('VALIDATION');
    expect(dataOf(given).user.nickname).toBe('새 친구');
    expect(me.user.nickname).toBe('디키');
  });

  test('must be 1 to 12 characters', async () => {
    const blank = await signupWith('U0000BBBB', 'blank_nick', '   ');
    const tooLong = await signupWith('U0000BBBB', 'long_nick', '가'.repeat(13));
    const longest = await signupWith('U0000BBBB', 'full_nick', '가'.repeat(12));

    expect(errorCodeOf(blank)).toBe('VALIDATION');
    expect(errorCodeOf(tooLong)).toBe('VALIDATION');
    expect(longest.status).toBe(200);
  });

  test('duplicates are allowed', async () => {
    const twin = await signupWith('U0000BBBB', 'twin_user', '디키');
    const third = await signupPersonal(ctx, 'U0000CCCC', 'third_user', '셋째');

    const renamed = await put('/me/profile', third.token, { nickname: '디키', name: '홍길동' });

    expect(twin.status).toBe(200);
    expect(dataOf(renamed).nickname).toBe('디키');
    expect(rowCount("users WHERE nickname = '디키'")).toBe(3);
  });

  test('PUT /me/profile changes it, and teammates see the new one', async () => {
    const { code, admin } = await createTeamWithAdmin(ctx, 'U0000BBBB', 'team_admin', '디자인팀');
    const member = await signupAndJoin(ctx, 'U0000CCCC', 'team_member', code, admin.token);

    const res = await put('/me/profile', member.token, { nickname: '  바뀐이름 ', name: '홍길동' });

    expect(res.status).toBe(200);
    expect(dataOf(res)).toMatchObject({
      id: member.user.id,
      nickname: '바뀐이름',
      loginId: 'team_member',
    });
    expect((await mine(admin.token)).members.map((m) => m.nickname)).toEqual([
      'team_admin',
      '바뀐이름',
    ]);
  });

  test('PUT /me/profile validates and needs a session', async () => {
    const anonymous = await put('/me/profile', undefined, { nickname: '이름', name: '홍길동' });
    const empty = await put('/me/profile', me.token, { nickname: '', name: '홍길동' });
    const missing = await put('/me/profile', me.token, {});
    const tooLong = await put('/me/profile', me.token, { nickname: '가'.repeat(13), name: '홍길동' });

    expect(anonymous.status).toBe(401);
    expect([empty, missing, tooLong].map(errorCodeOf)).toEqual([
      'VALIDATION',
      'VALIDATION',
      'VALIDATION',
    ]);
    expect(dataOf(await whoAmI(me.token)).nickname).toBe('디키');
  });
});

describe('PUT /me/password', () => {
  test('changes the password, keeps this session and revokes the others', async () => {
    const elsewhere = dataOf(await login(LOGIN_ID, PASSWORD));
    const bystander = await signupPersonal(ctx, 'U0000BBBB', 'bystander');

    const res = await changePassword(me.token, PASSWORD);

    expect(res.status).toBe(200);
    expect(dataOf(res)).toEqual({ ok: true });
    expect((await whoAmI(me.token)).status).toBe(200);
    expect((await whoAmI(elsewhere.token)).status).toBe(401);
    expect((await whoAmI(bystander.token)).status).toBe(200);
    expect((await login(LOGIN_ID, NEW_PASSWORD)).status).toBe(200);
    expect(errorCodeOf(await login(LOGIN_ID, PASSWORD))).toBe('INVALID_CREDENTIALS');
  });

  test('a wrong current password is INVALID_CREDENTIALS and revokes nothing', async () => {
    const elsewhere = dataOf(await login(LOGIN_ID, PASSWORD));

    const res = await changePassword(me.token, WRONG);

    expect(res.status).toBe(401);
    expect(errorCodeOf(res)).toBe('INVALID_CREDENTIALS');
    expect((await whoAmI(elsewhere.token)).status).toBe(200);
    expect((await login(LOGIN_ID, PASSWORD)).status).toBe(200);
  });

  test('the new password must meet the rules, and a session is required', async () => {
    const weak = await changePassword(me.token, PASSWORD, 'short');
    const anonymous = await put('/me/password', undefined, {
      currentPassword: PASSWORD,
      newPassword: NEW_PASSWORD,
    });

    expect(errorCodeOf(weak)).toBe('VALIDATION');
    expect(anonymous.status).toBe(401);
    expect((await login(LOGIN_ID, PASSWORD)).status).toBe(200);
  });
});

describe('currentPassword is not a free password oracle', () => {
  const wrongGuess = (turn: number) =>
    turn % 2 === 0
      ? changePassword(me.token, WRONG)
      : deleteAccount(me.token, { currentPassword: WRONG });

  test('wrong guesses on both routes share the login cap: the 11th is RATE_LIMITED', async () => {
    for (let turn = 0; turn < 10; turn += 1) {
      expect(errorCodeOf(await wrongGuess(turn))).toBe('INVALID_CREDENTIALS');
    }

    const blocked = [
      await changePassword(me.token, PASSWORD),
      await deleteAccount(me.token),
      await login(LOGIN_ID, PASSWORD),
    ];

    for (const res of blocked) {
      expect(res.status).toBe(429);
      expect(res.body.error).toEqual({ code: 'RATE_LIMITED', message: LOGIN_CAP_MESSAGE });
    }
    expect(dataOf(await whoAmI(me.token))).toMatchObject({ loginId: LOGIN_ID });
  });

  test('failed logins count against these routes too', async () => {
    for (let i = 0; i < 6; i += 1) await login(LOGIN_ID, WRONG);
    for (let i = 0; i < 4; i += 1) await changePassword(me.token, WRONG);

    expect((await changePassword(me.token, PASSWORD)).status).toBe(429);
  });

  test('a correct password leaves no failure behind', async () => {
    dataOf(await changePassword(me.token, PASSWORD));

    expect(rowCount('login_failures')).toBe(0);
  });
});

describe('POST /me/delete', () => {
  test('removes the account: token dead, login 아이디 free, and the 슬랙 아이디 signs up from scratch', async () => {
    const character = { body: 3, hat: 2, face: 1, neck: 1 };
    dataOf(await put('/me/character', me.token, { character }));

    const res = await deleteAccount(me.token);

    expect(res.status).toBe(200);
    expect(dataOf(res)).toEqual({ ok: true });
    expect((await whoAmI(me.token)).status).toBe(401);
    expect(errorCodeOf(await login(LOGIN_ID, PASSWORD))).toBe('INVALID_CREDENTIALS');
    expect(rowCount('users')).toBe(0);
    expect(rowCount('sessions')).toBe(0);

    const again = await signupPersonal(ctx, SLACK, LOGIN_ID, '다시 온 디키');
    expect(again.user).toMatchObject({
      loginId: LOGIN_ID,
      nickname: '다시 온 디키',
      slackId: SLACK,
      character: { body: 0, hat: 0, face: 0, neck: 0 },
      team: null,
      pendingJoin: null,
    });
    expect(again.user.id).not.toBe(me.user.id);
    expect((await login(LOGIN_ID, PASSWORD)).status).toBe(200);
  });

  test('a wrong password is INVALID_CREDENTIALS and deletes nothing', async () => {
    const res = await deleteAccount(me.token, { currentPassword: WRONG });

    expect(res.status).toBe(401);
    expect(errorCodeOf(res)).toBe('INVALID_CREDENTIALS');
    expect((await whoAmI(me.token)).status).toBe(200);
  });

  test('a member just disappears from the team', async () => {
    const { code, admin } = await createTeamWithAdmin(ctx, 'U0000BBBB', 'team_admin', '디자인팀');
    const member = await signupAndJoin(ctx, 'U0000CCCC', 'team_member', code, admin.token);

    dataOf(await deleteAccount(member.token));

    expect((await mine(admin.token)).members.map((m) => [m.nickname, m.role])).toEqual([
      ['team_admin', 'admin'],
    ]);
  });

  test('an admin with members needs a successor, and nothing is deleted without one', async () => {
    const { code, admin } = await createTeamWithAdmin(ctx, 'U0000BBBB', 'team_admin', '디자인팀');
    const member = await signupAndJoin(ctx, 'U0000CCCC', 'team_member', code, admin.token);
    const withSuccessor = (successorId: string) =>
      deleteAccount(admin.token, { currentPassword: PASSWORD, successorId });

    const missing = await deleteAccount(admin.token);
    const self = await withSuccessor(admin.user.id);
    const outsider = await withSuccessor(me.user.id);

    expect(missing.status).toBe(409);
    expect(errorCodeOf(missing)).toBe('SUCCESSOR_REQUIRED');
    expect(errorCodeOf(self)).toBe('VALIDATION');
    expect(errorCodeOf(outsider)).toBe('NOT_FOUND');
    expect(dataOf(await whoAmI(admin.token)).team).toMatchObject({ role: 'admin' });
    expect((await mine(member.token)).members).toHaveLength(2);
    expect(rowCount('login_failures')).toBe(0);
  });

  test('an admin hands over to the successor and is deleted', async () => {
    const { code, admin } = await createTeamWithAdmin(ctx, 'U0000BBBB', 'team_admin', '디자인팀');
    const member = await signupAndJoin(ctx, 'U0000CCCC', 'team_member', code, admin.token);

    const res = await deleteAccount(admin.token, {
      currentPassword: PASSWORD,
      successorId: member.user.id,
    });

    expect(res.status).toBe(200);
    expect((await whoAmI(admin.token)).status).toBe(401);
    expect((await mine(member.token)).members.map((m) => [m.nickname, m.role])).toEqual([
      ['team_member', 'admin'],
    ]);
  });

  test('an admin who is alone takes the team and its pending requests along', async () => {
    const { admin, team } = await createTeamWithAdmin(ctx, 'U0000BBBB', 'team_admin', '혼자팀');
    dataOf(await post('/teams/join', me.token, { teamId: team.id }));

    dataOf(await deleteAccount(admin.token));

    expect(rowCount('teams')).toBe(0);
    expect(rowCount('team_join_requests')).toBe(0);
    expect(dataOf(await whoAmI(me.token))).toMatchObject({ team: null, pendingJoin: null });
  });

  test('someone with a pending join request: the request goes too', async () => {
    const { admin, team } = await createTeamWithAdmin(ctx, 'U0000BBBB', 'team_admin', '디자인팀');
    dataOf(await post('/teams/join', me.token, { teamId: team.id }));

    dataOf(await deleteAccount(me.token));

    expect((await mine(admin.token)).joinRequests).toEqual([]);
    expect(rowCount('team_join_requests')).toBe(0);
  });

  test('limiter rows go with the account, so re-signup is not held back by old limits', async () => {
    // 한 시간 안에 인증번호 5번(가입 1 + 재설정 4)으로 slackId 한도를 채우고, 틀린 로그인과 틀린 팀 코드도 남긴다.
    for (let i = 0; i < 4; i += 1) await verify(ctx, SLACK, 'reset');
    for (let i = 0; i < 3; i += 1) await login(LOGIN_ID, WRONG);
    await post('/teams/join', me.token, { teamCode: 'ZZZZZZ' });
    expect(rowCount('team_code_failures')).toBe(1);

    dataOf(await deleteAccount(me.token));

    expect(rowCount('login_failures')).toBe(0);
    expect(rowCount('team_code_failures')).toBe(0);
    expect(rowCount('verification_events WHERE slack_id = ?', SLACK)).toBe(0);
    expect(rowCount('verification_codes WHERE slack_id = ?', SLACK)).toBe(0);
    expect(rowCount('verification_tokens WHERE slack_id = ?', SLACK)).toBe(0);
    expect((await signupPersonal(ctx, SLACK, 'back_again')).user.slackId).toBe(SLACK);
  });

  test('other accounts and their limiter rows are untouched', async () => {
    const bystander = await signupPersonal(ctx, 'U0000BBBB', 'bystander');
    await login('bystander', WRONG);

    dataOf(await deleteAccount(me.token));

    expect((await whoAmI(bystander.token)).status).toBe(200);
    expect(rowCount('login_failures WHERE login_key = ?', 'bystander')).toBe(1);
    expect(rowCount('users')).toBe(1);
  });

  test('needs a session and a password', async () => {
    const anonymous = await post('/me/delete', undefined, { currentPassword: PASSWORD });
    const noPassword = await post('/me/delete', me.token, {});

    expect(anonymous.status).toBe(401);
    expect(errorCodeOf(noPassword)).toBe('VALIDATION');
    expect((await whoAmI(me.token)).status).toBe(200);
  });
});

describe('the login 아이디 and the 슬랙 아이디 can never be changed', () => {
  const stored = () =>
    ctx.db.prepare('SELECT login_id, slack_id FROM users WHERE id = ?').get(me.user.id);
  const UNCHANGED = { login_id: LOGIN_ID, slack_id: SLACK };
  const OTHER = 'U0000ZZZZ';
  const OTHER_LOGIN = 'new_name_7';

  test('a loginId or slackId sent to any account route is ignored', async () => {
    const extras = { slackId: OTHER, loginId: OTHER_LOGIN };
    const responses = [
      await put('/me/profile', me.token, { nickname: '새이름', name: '홍길동', ...extras }),
      await put('/me/character', me.token, {
        character: { body: 1, hat: 1, face: 1, neck: 1 },
        ...extras,
      }),
      await put('/me/password', me.token, {
        currentPassword: PASSWORD,
        newPassword: NEW_PASSWORD,
        ...extras,
      }),
    ];

    expect(responses.map((r) => r.status)).toEqual([200, 200, 200]);
    expect(stored()).toEqual(UNCHANGED);
    expect(dataOf(await whoAmI(me.token))).toMatchObject({
      slackId: SLACK,
      nickname: '새이름',
      loginId: LOGIN_ID,
    });
    const bodies = JSON.stringify(responses.map((r) => r.body));
    expect(bodies).not.toContain(OTHER);
    expect(bodies).not.toContain(OTHER_LOGIN);
    expect((await login(LOGIN_ID, NEW_PASSWORD)).status).toBe(200);
    expect(errorCodeOf(await login(OTHER_LOGIN, NEW_PASSWORD))).toBe('INVALID_CREDENTIALS');
  });

  test('there is no route for either', async () => {
    const body = { slackId: OTHER, loginId: OTHER_LOGIN, currentPassword: PASSWORD };
    for (const url of ['/me/slack-id', '/me/slackId', '/me/login-id', '/me/loginId', '/me']) {
      expect((await put(url, me.token, body)).status).toBe(404);
      expect((await post(url, me.token, body)).status).toBe(404);
    }
    expect(stored()).toEqual(UNCHANGED);
  });
});
