import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import type { SessionResult, TeamDto, UserDto } from '@deeri/shared';
import {
  call,
  createTeamWithAdmin,
  createTestApp,
  dataOf,
  errorCodeOf,
  signupAndJoin,
  signupPersonal,
  teamIdOf,
  teamInvariantViolations,
  type TestContext,
  DEPARTMENT,
} from './helpers/testApp.js';

const ADMIN_SLACK = 'U0000AAAA';
const USER_SLACK = 'U0000BBBB';
const HANGUL = /[가-힣]/;
const ISO = /^\d{4}-\d{2}-\d{2}T/;

let ctx: TestContext;
let admin: SessionResult;
let code: string;

beforeEach(async () => {
  ctx = await createTestApp();
  ({ admin, code } = await createTeamWithAdmin(ctx, ADMIN_SLACK, 'team_admin', '디자인팀'));
});
afterEach(async () => {
  expect(teamInvariantViolations(ctx.db)).toEqual([]);
  await ctx.app.close();
});

const tokenOption = (token: string | undefined) => (token ? { token } : {});
const joinById = (token: string | undefined, teamId: unknown) =>
  call<UserDto>(ctx, 'POST', '/teams/join', { ...tokenOption(token), body: { teamId } });
const requestJoin = (token: string | undefined, teamCode: string) =>
  joinById(token, teamIdOf(ctx, teamCode));
const cancel = (token: string | undefined) =>
  call<UserDto>(ctx, 'POST', '/teams/join/cancel', tokenOption(token));
const decide = (action: 'approve' | 'reject', token: string | undefined, userId: string) =>
  call<TeamDto>(ctx, 'POST', `/teams/mine/requests/${action}`, {
    ...tokenOption(token),
    body: { userId },
  });
const me = async (token: string) => dataOf(await call<UserDto>(ctx, 'GET', '/me', { token }));
const mine = async (token: string) =>
  dataOf(await call<TeamDto>(ctx, 'GET', '/teams/mine', { token }));
const rolesOf = (team: TeamDto) => team.members.map((m) => [m.nickname, m.role]);
const requestCount = () =>
  ctx.db.prepare('SELECT COUNT(*) AS n FROM team_join_requests').get()?.['n'];

describe('POST /teams/join', () => {
  test('creates a pending request instead of making the caller a member', async () => {
    const user = await signupPersonal(ctx, USER_SLACK, 'late_joiner');

    const res = await requestJoin(user.token, code);

    expect(res.status).toBe(200);
    expect(dataOf(res)).toMatchObject({
      id: user.user.id,
      team: null,
      pendingJoin: {
        teamId: teamIdOf(ctx, code),
        teamName: '디자인팀',
        requestedAt: expect.stringMatching(ISO),
      },
    });
    expect(await me(user.token)).toEqual(dataOf(res));
    expect(rolesOf(await mine(admin.token))).toEqual([['team_admin', 'admin']]);
  });

  test('the admin sees pending requests oldest first; members see none', async () => {
    const member = await signupAndJoin(ctx, USER_SLACK, 'team_member', code, admin.token);
    const first = await signupPersonal(ctx, 'U0000CCCC', 'first_asker');
    dataOf(await requestJoin(first.token, code));
    ctx.clock.advance(1000);
    const second = await signupPersonal(ctx, 'U0000DDDD', 'second_asker');
    dataOf(await requestJoin(second.token, code));

    const asAdmin = await mine(admin.token);
    const asMember = await mine(member.token);

    expect(asAdmin.joinRequests).toEqual([
      {
        userId: first.user.id,
        nickname: 'first_asker',
        slackId: 'U0000CCCC',
        character: first.user.character,
        requestedAt: expect.stringMatching(ISO),
      },
      expect.objectContaining({ userId: second.user.id, nickname: 'second_asker' }),
    ]);
    expect(asMember.joinRequests).toEqual([]);
    expect(rolesOf(asMember)).toEqual(rolesOf(asAdmin));
  });

  test('a new request replaces the previous pending one', async () => {
    const other = await createTeamWithAdmin(ctx, 'U0000CCCC', 'other_admin', '개발팀');
    const user = await signupPersonal(ctx, USER_SLACK, 'late_joiner');
    dataOf(await requestJoin(user.token, code));

    const res = await requestJoin(user.token, other.code);

    expect(dataOf(res).pendingJoin).toMatchObject({ teamName: '개발팀', teamId: other.team.id });
    expect((await mine(admin.token)).joinRequests).toEqual([]);
    expect((await mine(other.admin.token)).joinRequests).toHaveLength(1);
    expect(requestCount()).toBe(1);
  });

  test('requesting the same team again keeps one row and does not re-notify the admin', async () => {
    const user = await signupPersonal(ctx, USER_SLACK, 'late_joiner');
    const first = dataOf(await requestJoin(user.token, code));
    ctx.clock.advance(60_000);

    const again = dataOf(await requestJoin(user.token, code));

    expect(again.pendingJoin).toEqual(first.pendingJoin);
    expect(requestCount()).toBe(1);
    expect(ctx.sender.notifications).toHaveLength(1);
  });

  test('the schema itself allows only one pending request per user', async () => {
    const user = await signupPersonal(ctx, USER_SLACK, 'late_joiner');
    dataOf(await requestJoin(user.token, code));
    const teamId = dataOf(await call<TeamDto>(ctx, 'GET', '/teams/mine', { token: admin.token })).id;

    expect(() =>
      ctx.db
        .prepare('INSERT INTO team_join_requests (user_id, team_id, requested_at) VALUES (?, ?, ?)')
        .run(user.user.id, teamId, 1),
    ).toThrow(/UNIQUE|PRIMARY/);
  });

  test('an unknown team id gives TEAM_NOT_FOUND and no request', async () => {
    const user = await signupPersonal(ctx, USER_SLACK, 'late_joiner');

    const res = await joinById(user.token, 'no-such-team');

    expect(res.status).toBe(404);
    expect(errorCodeOf(res)).toBe('TEAM_NOT_FOUND');
    expect((await me(user.token)).pendingJoin).toBeNull();
  });

  test('a user already in a team gets ALREADY_IN_TEAM', async () => {
    const other = await createTeamWithAdmin(ctx, USER_SLACK, 'other_admin', '개발팀');

    const res = await requestJoin(other.admin.token, code);

    expect(res.status).toBe(409);
    expect(errorCodeOf(res)).toBe('ALREADY_IN_TEAM');
    expect(requestCount()).toBe(0);
  });

  test('a code heard from a member also works, case-insensitively, with the same result', async () => {
    const user = await signupPersonal(ctx, USER_SLACK, 'late_joiner');

    const res = await call<UserDto>(ctx, 'POST', '/teams/join', {
      token: user.token,
      body: { teamCode: ` ${code.toLowerCase()} ` },
    });

    expect(res.status).toBe(200);
    expect(dataOf(res).pendingJoin).toEqual({
      teamId: teamIdOf(ctx, code),
      teamDepartment: DEPARTMENT,
      teamName: '디자인팀',
      requestedAt: expect.stringMatching(ISO),
    });
    expect(dataOf(res).team).toBeNull();
    expect((await mine(admin.token)).joinRequests.map((r) => r.nickname)).toEqual(['late_joiner']);
  });

  test('an unknown or malformed code, or a code passed as the id, creates nothing', async () => {
    const user = await signupPersonal(ctx, USER_SLACK, 'late_joiner');
    const byCode = (teamCode: string) =>
      call(ctx, 'POST', '/teams/join', { token: user.token, body: { teamCode } });

    expect(errorCodeOf(await byCode('ZZZZZZ'))).toBe('TEAM_NOT_FOUND');
    expect(errorCodeOf(await byCode('nope'))).toBe('VALIDATION');
    expect(errorCodeOf(await joinById(user.token, code))).toBe('TEAM_NOT_FOUND');
    expect(requestCount()).toBe(0);
  });

  test('exactly one of teamId and teamCode must be given', async () => {
    const user = await signupPersonal(ctx, USER_SLACK, 'late_joiner');
    const join = (body: object) => call(ctx, 'POST', '/teams/join', { token: user.token, body });

    const both = await join({ teamId: teamIdOf(ctx, code), teamCode: code });
    const neither = await join({});

    expect(both.status).toBe(400);
    expect(errorCodeOf(both)).toBe('VALIDATION');
    expect(errorCodeOf(neither)).toBe('VALIDATION');
    expect(requestCount()).toBe(0);
  });

  test('requires a bearer token and a team id', async () => {
    const user = await signupPersonal(ctx, USER_SLACK, 'late_joiner');

    expect((await joinById(undefined, teamIdOf(ctx, code))).status).toBe(401);
    expect(errorCodeOf(await joinById(user.token, ''))).toBe('VALIDATION');
    expect(errorCodeOf(await joinById(user.token, 5))).toBe('VALIDATION');
  });
});

describe('POST /teams/join/cancel', () => {
  test('removes the pending request', async () => {
    const user = await signupPersonal(ctx, USER_SLACK, 'late_joiner');
    dataOf(await requestJoin(user.token, code));

    const res = await cancel(user.token);

    expect(dataOf(res)).toMatchObject({ team: null, pendingJoin: null });
    expect((await mine(admin.token)).joinRequests).toEqual([]);
  });

  test('gives JOIN_REQUEST_NOT_FOUND when there is nothing pending', async () => {
    const user = await signupPersonal(ctx, USER_SLACK, 'late_joiner');

    const res = await cancel(user.token);

    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      success: false,
      data: null,
      error: { code: 'JOIN_REQUEST_NOT_FOUND', message: expect.stringMatching(HANGUL) },
    });
    expect((await cancel(undefined)).status).toBe(401);
  });
});

describe('POST /teams/create with a pending request', () => {
  test('creating a team cancels the caller’s pending request', async () => {
    const user = await signupPersonal(ctx, USER_SLACK, 'late_joiner');
    dataOf(await requestJoin(user.token, code));

    dataOf(await call(ctx, 'POST', '/teams/create', { token: user.token, body: { department: '테스트본부', name: '새팀' } }));

    expect((await mine(admin.token)).joinRequests).toEqual([]);
    expect(await me(user.token)).toMatchObject({ team: { role: 'admin' }, pendingJoin: null });
    expect(requestCount()).toBe(0);
  });
});

describe('POST /teams/mine/requests/approve', () => {
  test('makes the requester a member and removes the request', async () => {
    const user = await signupPersonal(ctx, USER_SLACK, 'late_joiner');
    dataOf(await requestJoin(user.token, code));

    const res = await decide('approve', admin.token, user.user.id);

    expect(res.status).toBe(200);
    expect(rolesOf(dataOf(res))).toEqual([
      ['team_admin', 'admin'],
      ['late_joiner', 'member'],
    ]);
    expect(dataOf(res).joinRequests).toEqual([]);
    expect(await me(user.token)).toMatchObject({
      team: { code, role: 'member' },
      pendingJoin: null,
    });
  });

  test('approving twice gives JOIN_REQUEST_NOT_FOUND', async () => {
    const user = await signupPersonal(ctx, USER_SLACK, 'late_joiner');
    dataOf(await requestJoin(user.token, code));
    dataOf(await decide('approve', admin.token, user.user.id));

    const again = await decide('approve', admin.token, user.user.id);

    expect(again.status).toBe(404);
    expect(errorCodeOf(again)).toBe('JOIN_REQUEST_NOT_FOUND');
  });

  test('if the requester somehow already has a team, the request is dropped with ALREADY_IN_TEAM', async () => {
    const other = await createTeamWithAdmin(ctx, 'U0000CCCC', 'other_admin', '개발팀');
    const user = await signupPersonal(ctx, USER_SLACK, 'late_joiner');
    dataOf(await requestJoin(user.token, code));
    // API로는 만들 수 없는 상태를 직접 만든다: 요청은 남아 있는데 이미 다른 팀 소속.
    ctx.db
      .prepare('UPDATE users SET team_id = ?, joined_at = ? WHERE id = ?')
      .run(other.team.id, 1, user.user.id);

    const res = await decide('approve', admin.token, user.user.id);

    expect(res.status).toBe(409);
    expect(errorCodeOf(res)).toBe('ALREADY_IN_TEAM');
    expect(requestCount()).toBe(0);
    expect((await me(user.token)).team).toMatchObject({ code: other.code, role: 'member' });
  });
});

describe('POST /teams/mine/requests/reject', () => {
  test('removes the request without adding a member', async () => {
    const user = await signupPersonal(ctx, USER_SLACK, 'late_joiner');
    dataOf(await requestJoin(user.token, code));

    const res = await decide('reject', admin.token, user.user.id);

    expect(res.status).toBe(200);
    expect(rolesOf(dataOf(res))).toEqual([['team_admin', 'admin']]);
    expect(dataOf(res).joinRequests).toEqual([]);
    expect(await me(user.token)).toMatchObject({ team: null, pendingJoin: null });
  });

  test('a rejected user can ask again', async () => {
    const user = await signupPersonal(ctx, USER_SLACK, 'late_joiner');
    dataOf(await requestJoin(user.token, code));
    dataOf(await decide('reject', admin.token, user.user.id));

    expect(dataOf(await requestJoin(user.token, code)).pendingJoin).not.toBeNull();
  });
});

describe.each(['approve', 'reject'] as const)('who may %s', (action) => {
  test('a member is FORBIDDEN', async () => {
    const member = await signupAndJoin(ctx, 'U0000CCCC', 'team_member', code, admin.token);
    const user = await signupPersonal(ctx, USER_SLACK, 'late_joiner');
    dataOf(await requestJoin(user.token, code));

    const res = await decide(action, member.token, user.user.id);

    expect(res.status).toBe(403);
    expect(errorCodeOf(res)).toBe('FORBIDDEN');
    expect((await me(user.token)).pendingJoin).not.toBeNull();
  });

  test('a user with no team gets NOT_IN_TEAM, and no token gets 401', async () => {
    const user = await signupPersonal(ctx, USER_SLACK, 'late_joiner');
    dataOf(await requestJoin(user.token, code));

    expect(errorCodeOf(await decide(action, user.token, user.user.id))).toBe('NOT_IN_TEAM');
    expect((await decide(action, undefined, user.user.id)).status).toBe(401);
  });

  test('an admin cannot decide a request addressed to another team', async () => {
    const other = await createTeamWithAdmin(ctx, 'U0000CCCC', 'other_admin', '개발팀');
    const user = await signupPersonal(ctx, USER_SLACK, 'late_joiner');
    dataOf(await requestJoin(user.token, code));

    const res = await decide(action, other.admin.token, user.user.id);

    expect(res.status).toBe(404);
    expect(errorCodeOf(res)).toBe('JOIN_REQUEST_NOT_FOUND');
    expect((await me(user.token)).pendingJoin).toMatchObject({ teamId: teamIdOf(ctx, code) });
  });

  test('an unknown user or a user without a request gives JOIN_REQUEST_NOT_FOUND', async () => {
    const user = await signupPersonal(ctx, USER_SLACK, 'late_joiner');

    expect(errorCodeOf(await decide(action, admin.token, user.user.id))).toBe(
      'JOIN_REQUEST_NOT_FOUND',
    );
    expect(errorCodeOf(await decide(action, admin.token, 'no-such-user'))).toBe(
      'JOIN_REQUEST_NOT_FOUND',
    );
  });
});

describe('notifications', () => {
  test('the admin is DMed when a request is created', async () => {
    const user = await signupPersonal(ctx, USER_SLACK, 'late_joiner');

    dataOf(await requestJoin(user.token, code));

    expect(ctx.sender.notifications).toEqual([
      {
        slackId: ADMIN_SLACK,
        text: 'late_joiner님이 디자인팀 팀 가입을 요청했습니다. Deeri의 팀 › 팀원에서 승인해 주세요.',
      },
    ]);
  });

  test('the requester is DMed on approval and on rejection', async () => {
    const approved = await signupPersonal(ctx, USER_SLACK, 'late_joiner');
    const rejected = await signupPersonal(ctx, 'U0000CCCC', 'other_asker');
    dataOf(await requestJoin(approved.token, code));
    dataOf(await requestJoin(rejected.token, code));

    dataOf(await decide('approve', admin.token, approved.user.id));
    dataOf(await decide('reject', admin.token, rejected.user.id));

    const toRequesters = ctx.sender.notifications.filter((n) => n.slackId !== ADMIN_SLACK);
    expect(toRequesters).toEqual([
      { slackId: USER_SLACK, text: expect.stringMatching(/디자인팀.*승인/) },
      { slackId: 'U0000CCCC', text: expect.stringMatching(/디자인팀.*반려/) },
    ]);
  });

  test('a failing notification never fails the request', async () => {
    const user = await signupPersonal(ctx, USER_SLACK, 'late_joiner');
    ctx.sender.failNotifications = true;

    const requested = await requestJoin(user.token, code);
    const approved = await decide('approve', admin.token, user.user.id);

    expect(requested.status).toBe(200);
    expect(approved.status).toBe(200);
    expect((await me(user.token)).team).toMatchObject({ role: 'member' });
  });
});

describe('guessing team codes', () => {
  const HOUR_MS = 60 * 60 * 1000;
  const WRONG_CODE = 'ZZZZZZ';
  const byCode = (token: string, teamCode: string) =>
    call<UserDto>(ctx, 'POST', '/teams/join', { token, body: { teamCode } });
  const failTimes = async (token: string, times: number) => {
    for (let i = 0; i < times; i += 1) {
      expect(errorCodeOf(await byCode(token, WRONG_CODE))).toBe('TEAM_NOT_FOUND');
    }
  };

  test('an unknown id and an unknown code give the identical response', async () => {
    const user = await signupPersonal(ctx, USER_SLACK, 'late_joiner');

    const unknownId = await joinById(user.token, 'no-such-team');
    const unknownCode = await byCode(user.token, WRONG_CODE);

    expect(unknownId.status).toBe(404);
    expect(unknownCode.status).toBe(404);
    expect(unknownCode.body).toEqual(unknownId.body);
  });

  test('after 10 failed code lookups in an hour even the right code is RATE_LIMITED', async () => {
    const user = await signupPersonal(ctx, USER_SLACK, 'late_joiner');
    await failTimes(user.token, 10);

    const blocked = await byCode(user.token, code);

    expect(blocked.status).toBe(429);
    expect(blocked.body).toEqual({
      success: false,
      data: null,
      error: { code: 'RATE_LIMITED', message: expect.stringMatching(HANGUL) },
    });
    expect(requestCount()).toBe(0);
  });

  test('nine failures do not block the tenth attempt', async () => {
    const user = await signupPersonal(ctx, USER_SLACK, 'late_joiner');
    await failTimes(user.token, 9);

    expect((await byCode(user.token, code)).status).toBe(200);
  });

  test('the window rolls: an hour after the first failures the code works again', async () => {
    const user = await signupPersonal(ctx, USER_SLACK, 'late_joiner');
    await failTimes(user.token, 5);
    ctx.clock.advance(HOUR_MS / 2);
    await failTimes(user.token, 5);
    expect((await byCode(user.token, code)).status).toBe(429);

    ctx.clock.advance(HOUR_MS / 2 + 1);

    expect((await byCode(user.token, code)).status).toBe(200);
  });

  test('blocked attempts are not counted, so the block does not extend itself', async () => {
    const user = await signupPersonal(ctx, USER_SLACK, 'late_joiner');
    await failTimes(user.token, 10);
    ctx.clock.advance(HOUR_MS - 1000);
    expect((await byCode(user.token, WRONG_CODE)).status).toBe(429);

    ctx.clock.advance(1001);

    expect((await byCode(user.token, code)).status).toBe(200);
  });

  test('the cap is per user and does not touch joining by id', async () => {
    const guesser = await signupPersonal(ctx, USER_SLACK, 'late_joiner');
    const other = await signupPersonal(ctx, 'U0000CCCC', 'other_asker');
    await failTimes(guesser.token, 10);

    expect((await byCode(other.token, code)).status).toBe(200);
    expect((await requestJoin(guesser.token, code)).status).toBe(200);
  });

  test('unknown ids and successful code lookups are not counted as failures', async () => {
    const user = await signupPersonal(ctx, USER_SLACK, 'late_joiner');
    for (let i = 0; i < 12; i += 1) {
      expect(errorCodeOf(await joinById(user.token, 'no-such-team'))).toBe('TEAM_NOT_FOUND');
      expect((await byCode(user.token, code)).status).toBe(200);
    }
  });
});
