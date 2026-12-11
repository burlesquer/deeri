import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import type { SessionResult, TeamDto, TeamSearchResult, UserDto } from '@deeri/shared';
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
} from './helpers/testApp.js';

const ADMIN_SLACK = 'U0000AAAA';
const MEMBER_SLACK = 'U0000BBBB';
const HANGUL = /[가-힣]/;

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

const leave = (token: string | undefined, body?: object) =>
  call<UserDto>(ctx, 'POST', '/teams/mine/leave', {
    ...(token ? { token } : {}),
    ...(body ? { body } : {}),
  });
const me = async (token: string) => dataOf(await call<UserDto>(ctx, 'GET', '/me', { token }));
const mine = async (token: string) =>
  dataOf(await call<TeamDto>(ctx, 'GET', '/teams/mine', { token }));
const rolesOf = (team: TeamDto) => team.members.map((m) => [m.nickname, m.role]);
const searchIds = async (token: string) =>
  dataOf(
    await call<TeamSearchResult>(ctx, 'GET', '/teams/search?q=%ED%8C%80', { token }),
  ).items.map((t) => t.id);
const count = (table: string) => ctx.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()?.['n'];

describe('POST /teams/mine/leave', () => {
  test('a member just leaves', async () => {
    const member = await signupAndJoin(ctx, MEMBER_SLACK, 'team_member', code, admin.token);

    const res = await leave(member.token);

    expect(res.status).toBe(200);
    expect(dataOf(res)).toMatchObject({ id: member.user.id, team: null, pendingJoin: null });
    expect(rolesOf(await mine(admin.token))).toEqual([['team_admin', 'admin']]);
    expect(errorCodeOf(await call(ctx, 'GET', '/teams/mine', { token: member.token }))).toBe(
      'NOT_IN_TEAM',
    );
  });

  test('a member leaving ignores any successorId and works with an empty body', async () => {
    const member = await signupAndJoin(ctx, MEMBER_SLACK, 'team_member', code, admin.token);

    const res = await leave(member.token, { successorId: admin.user.id });

    expect(dataOf(res).team).toBeNull();
    expect(rolesOf(await mine(admin.token))).toEqual([['team_admin', 'admin']]);
  });

  test('someone who left can request to join again', async () => {
    const member = await signupAndJoin(ctx, MEMBER_SLACK, 'team_member', code, admin.token);
    dataOf(await leave(member.token));

    const res = await call<UserDto>(ctx, 'POST', '/teams/join', {
      token: member.token,
      body: { teamId: teamIdOf(ctx, code) },
    });

    expect(dataOf(res).pendingJoin).toMatchObject({ teamId: teamIdOf(ctx, code) });
  });

  test('an admin with other members must name a successor', async () => {
    await signupAndJoin(ctx, MEMBER_SLACK, 'team_member', code, admin.token);

    const res = await leave(admin.token);

    expect(res.status).toBe(409);
    expect(res.body).toEqual({
      success: false,
      data: null,
      error: { code: 'SUCCESSOR_REQUIRED', message: expect.stringMatching(HANGUL) },
    });
    expect((await me(admin.token)).team).toMatchObject({ role: 'admin' });
  });

  test('an admin hands over to the successor and leaves', async () => {
    const member = await signupAndJoin(ctx, MEMBER_SLACK, 'team_member', code, admin.token);
    const other = await signupAndJoin(ctx, 'U0000CCCC', 'other_member', code, admin.token);

    const res = await leave(admin.token, { successorId: other.user.id });

    expect(res.status).toBe(200);
    expect(dataOf(res)).toMatchObject({ id: admin.user.id, team: null });
    expect(rolesOf(await mine(member.token))).toEqual([
      ['other_member', 'admin'],
      ['team_member', 'member'],
    ]);
    expect((await me(other.token)).team).toMatchObject({ code, role: 'admin' });
  });

  test('pending requests survive a handover and the new admin sees them', async () => {
    const member = await signupAndJoin(ctx, MEMBER_SLACK, 'team_member', code, admin.token);
    const asker = await signupPersonal(ctx, 'U0000CCCC', 'late_joiner');
    dataOf(await call(ctx, 'POST', '/teams/join', { token: asker.token, body: { teamId: teamIdOf(ctx, code) } }));

    dataOf(await leave(admin.token, { successorId: member.user.id }));

    expect((await mine(member.token)).joinRequests.map((r) => r.nickname)).toEqual(['late_joiner']);
  });

  test('the successor must be another member of the same team', async () => {
    await signupAndJoin(ctx, MEMBER_SLACK, 'team_member', code, admin.token);
    const other = await createTeamWithAdmin(ctx, 'U0000CCCC', 'other_admin', '개발팀');
    const solo = await signupPersonal(ctx, 'U0000DDDD', 'solo_user');
    const asker = await signupPersonal(ctx, 'U0000EEEE', 'late_joiner');
    dataOf(await call(ctx, 'POST', '/teams/join', { token: asker.token, body: { teamId: teamIdOf(ctx, code) } }));

    const self = await leave(admin.token, { successorId: admin.user.id });
    const otherTeam = await leave(admin.token, { successorId: other.admin.user.id });
    const noTeam = await leave(admin.token, { successorId: solo.user.id });
    const onlyRequested = await leave(admin.token, { successorId: asker.user.id });
    const missing = await leave(admin.token, { successorId: 'no-such-user' });

    expect(self.status).toBe(400);
    expect(errorCodeOf(self)).toBe('VALIDATION');
    for (const res of [otherTeam, noTeam, onlyRequested, missing]) {
      expect(res.status).toBe(404);
      expect(errorCodeOf(res)).toBe('NOT_FOUND');
    }
    expect((await me(admin.token)).team).toMatchObject({ code, role: 'admin' });
    expect((await me(other.admin.token)).team).toMatchObject({ role: 'admin' });
  });

  test('an admin who is alone deletes the team and its pending requests', async () => {
    const asker = await signupPersonal(ctx, MEMBER_SLACK, 'late_joiner');
    dataOf(await call(ctx, 'POST', '/teams/join', { token: asker.token, body: { teamId: teamIdOf(ctx, code) } }));

    const teamId = teamIdOf(ctx, code);
    const res = await leave(admin.token);

    expect(res.status).toBe(200);
    expect(dataOf(res)).toMatchObject({ team: null, pendingJoin: null });
    expect(count('teams')).toBe(0);
    expect(count('team_join_requests')).toBe(0);
    expect(await searchIds(admin.token)).toEqual([]);
    expect(await me(asker.token)).toMatchObject({ team: null, pendingJoin: null });
    const rejoin = await call(ctx, 'POST', '/teams/join', {
      token: asker.token,
      body: { teamId },
    });
    expect(errorCodeOf(rejoin)).toBe('TEAM_NOT_FOUND');
  });

  test('an admin who is alone can leave even with a stray successorId', async () => {
    const res = await leave(admin.token, { successorId: 'whoever' });

    expect(res.status).toBe(200);
    expect(count('teams')).toBe(0);
  });

  test('after the last member leaves, the former admin can create a new team', async () => {
    dataOf(await leave(admin.token));

    const created = await call<TeamDto>(ctx, 'POST', '/teams/create', {
      token: admin.token,
      body: { department: '테스트본부', name: '새출발팀' },
    });

    expect(created.status).toBe(200);
    expect(dataOf(created).code).not.toBe(code);
  });

  test('other teams are untouched when a team is deleted', async () => {
    const other = await createTeamWithAdmin(ctx, MEMBER_SLACK, 'other_admin', '개발팀');

    dataOf(await leave(admin.token));

    expect(await searchIds(other.admin.token)).toEqual([other.team.id]);
    expect(rolesOf(await mine(other.admin.token))).toEqual([['other_admin', 'admin']]);
  });

  test('a user with no team gets NOT_IN_TEAM; no token gets 401; bad body is VALIDATION', async () => {
    const solo = await signupPersonal(ctx, MEMBER_SLACK, 'solo_user');

    expect(errorCodeOf(await leave(solo.token))).toBe('NOT_IN_TEAM');
    expect((await leave(undefined)).status).toBe(401);
    expect(errorCodeOf(await leave(admin.token, { successorId: 5 }))).toBe('VALIDATION');
  });
});
