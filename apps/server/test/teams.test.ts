import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import {
  TEAM_CODE_ALPHABET,
  type TeamDto,
  type TeamSearchResult,
  type UserDto,
} from '@deeri/shared';
import {
  call,
  createTeamWithAdmin,
  createTestApp,
  dataOf,
  errorCodeOf,
  signupAndJoin,
  signupPersonal,
  teamInvariantViolations,
  type TestContext,
  DEPARTMENT,
  realNameFor,
} from './helpers/testApp.js';

const ADMIN_SLACK = 'U0000AAAA';
const MEMBER_SLACK = 'U0000BBBB';
const HANGUL = /[가-힣]/;

let ctx: TestContext;
beforeEach(async () => {
  ctx = await createTestApp();
});
afterEach(async () => {
  expect(teamInvariantViolations(ctx.db)).toEqual([]);
  await ctx.app.close();
});

const tokenOption = (token: string | undefined) => (token ? { token } : {});
const create = (token: string | undefined, name: string) =>
  call<TeamDto>(ctx, 'POST', '/teams/create', { ...tokenOption(token), body: { department: '테스트본부', name } });
const search = (token: string | undefined, q: string) =>
  call<TeamSearchResult>(ctx, 'GET', `/teams/search?q=${encodeURIComponent(q)}`, tokenOption(token));
const transfer = (token: string, userId: string) =>
  call<TeamDto>(ctx, 'POST', '/teams/mine/transfer', { token, body: { userId } });
const me = async (token: string) => dataOf(await call<UserDto>(ctx, 'GET', '/me', { token }));
const rolesOf = (team: TeamDto) => team.members.map((m) => [m.nickname, m.role]);

describe('POST /teams/create', () => {
  test('creates a team with a fresh code and makes the caller admin', async () => {
    const user = await signupPersonal(ctx, ADMIN_SLACK, 'founder_01');

    const res = await create(user.token, '  픽셀팀  ');

    expect(res.status).toBe(200);
    const team = dataOf(res);
    expect(team.name).toBe('픽셀팀');
    expect(team.code).toHaveLength(6);
    expect([...team.code].every((ch) => TEAM_CODE_ALPHABET.includes(ch))).toBe(true);
    expect(rolesOf(team)).toEqual([['founder_01', 'admin']]);
    expect(team.joinRequests).toEqual([]);
    expect((await me(user.token)).team).toEqual({
      id: team.id,
      department: DEPARTMENT,
      name: '픽셀팀',
      code: team.code,
      role: 'admin',
      welfareManager: true,
      assetManager: true,
      parkingManager: true,
      weeklyReportManager: true,
    });
  });

  test('a user already in a team gets ALREADY_IN_TEAM and no team is created', async () => {
    const { admin, team } = await createTeamWithAdmin(ctx, ADMIN_SLACK, 'team_admin', '디자인팀');

    const res = await create(admin.token, '두번째팀');

    expect(res.status).toBe(409);
    expect(res.body).toEqual({
      success: false,
      data: null,
      error: { code: 'ALREADY_IN_TEAM', message: expect.stringMatching(HANGUL) },
    });
    expect(dataOf(await search(admin.token, '팀')).items.map((t) => t.id)).toEqual([team.id]);
  });

  test('a member of a team cannot create another one either', async () => {
    const { code, admin } = await createTeamWithAdmin(ctx, ADMIN_SLACK, 'team_admin', '디자인팀');
    const member = await signupAndJoin(ctx, MEMBER_SLACK, 'team_member', code, admin.token);

    expect(errorCodeOf(await create(member.token, '두번째팀'))).toBe('ALREADY_IN_TEAM');
  });

  test('requires a bearer token and a valid name', async () => {
    const user = await signupPersonal(ctx, ADMIN_SLACK, 'founder_01');

    expect((await create(undefined, '픽셀팀')).status).toBe(401);
    const tooShort = await create(user.token, 'x');
    expect(tooShort.status).toBe(400);
    expect(errorCodeOf(tooShort)).toBe('VALIDATION');
    expect((await me(user.token)).team).toBeNull();
  });
});

describe('GET /teams/search', () => {
  test('finds teams by case-insensitive substring with member counts', async () => {
    const { code, admin, team } = await createTeamWithAdmin(
      ctx,
      ADMIN_SLACK,
      'team_admin',
      'Pixel Design',
    );
    await signupAndJoin(ctx, MEMBER_SLACK, 'team_member', code, admin.token);

    const res = await search(admin.token, 'pixel des');

    expect(res.status).toBe(200);
    expect(dataOf(res).items).toEqual([
      { id: team.id, department: DEPARTMENT, name: 'Pixel Design', maskedCode: `${code.slice(0, 2)}****`, memberCount: 2 },
    ]);
  });

  test('a logged-in user with no team can search', async () => {
    const { code, team } = await createTeamWithAdmin(ctx, ADMIN_SLACK, 'team_admin', '디자인팀');
    const user = await signupPersonal(ctx, MEMBER_SLACK, 'late_joiner');

    expect(dataOf(await search(user.token, '디자인')).items).toEqual([
      { id: team.id, department: DEPARTMENT, name: '디자인팀', maskedCode: `${code.slice(0, 2)}****`, memberCount: 1 },
    ]);
  });

  test('requires a valid session', async () => {
    await createTeamWithAdmin(ctx, ADMIN_SLACK, 'team_admin', '디자인팀');

    const none = await search(undefined, '디자인');
    const bogus = await search('bogus-token', '디자인');

    expect(none.status).toBe(401);
    expect(none.body).toEqual({
      success: false,
      data: null,
      error: { code: 'UNAUTHORIZED', message: expect.stringMatching(HANGUL) },
    });
    expect(bogus.status).toBe(401);
  });

  test('treats %, _ and \\ literally: they are not wildcards', async () => {
    const { admin } = await createTeamWithAdmin(ctx, ADMIN_SLACK, 'team_admin', '디자인팀');
    const odd = await createTeamWithAdmin(ctx, MEMBER_SLACK, 'odd_admin', '100%_팀\\x');
    const names = async (q: string) =>
      dataOf(await search(admin.token, q)).items.map((t) => t.name);

    expect(await names('%')).toEqual([odd.team.name]);
    expect(await names('_')).toEqual([odd.team.name]);
    expect(await names('\\')).toEqual([odd.team.name]);
    expect(await names('%_팀')).toEqual([odd.team.name]);
    expect(await names('디%')).toEqual([]);
    expect(await names('디자_')).toEqual([]);
    expect(dataOf(await search(admin.token, '%%')).total).toBe(0);
  });

  test('requires a query', async () => {
    const user = await signupPersonal(ctx, MEMBER_SLACK, 'late_joiner');

    const res = await call(ctx, 'GET', '/teams/search', { token: user.token });

    expect(res.status).toBe(400);
    expect(errorCodeOf(res)).toBe('VALIDATION');
  });
});

describe('GET /teams/mine', () => {
  test('lists members admin first, then by join time', async () => {
    const { code, admin } = await createTeamWithAdmin(ctx, ADMIN_SLACK, 'team_admin', '디자인팀');
    const second = await signupAndJoin(ctx, MEMBER_SLACK, 'member_one', code, admin.token);
    const third = await signupAndJoin(ctx, 'U0000CCCC', 'member_two', code, admin.token);
    // 관리자를 가장 늦게 들어온 사람에게 넘겨도 관리자가 맨 앞이어야 한다.
    dataOf(await transfer(admin.token, third.user.id));

    const res = await call<TeamDto>(ctx, 'GET', '/teams/mine', { token: second.token });

    const team = dataOf(res);
    expect(team).toMatchObject({ name: '디자인팀', code });
    expect(rolesOf(team)).toEqual([
      ['member_two', 'admin'],
      ['team_admin', 'member'],
      ['member_one', 'member'],
    ]);
    expect(team.members[0]).toEqual({
      id: third.user.id,
      nickname: 'member_two',
      name: realNameFor('member_two'),
      slackId: 'U0000CCCC',
      role: 'admin',
      welfareManager: false,
      assetManager: false,
      parkingManager: false,
      weeklyReportManager: false,
      character: third.user.character,
      joinedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
    });
  });

  test('a user with no team gets NOT_IN_TEAM', async () => {
    const { token } = await signupPersonal(ctx, ADMIN_SLACK, 'solo_user');

    const res = await call(ctx, 'GET', '/teams/mine', { token });

    expect(res.status).toBe(404);
    expect(errorCodeOf(res)).toBe('NOT_IN_TEAM');
  });
});

describe('POST /teams/mine/transfer', () => {
  test('admin hands over the role and exactly one admin remains', async () => {
    const { code, admin } = await createTeamWithAdmin(ctx, ADMIN_SLACK, 'team_admin', '디자인팀');
    const member = await signupAndJoin(ctx, MEMBER_SLACK, 'team_member', code, admin.token);

    const res = await transfer(admin.token, member.user.id);

    expect(res.status).toBe(200);
    expect(rolesOf(dataOf(res))).toEqual([
      ['team_member', 'admin'],
      ['team_admin', 'member'],
    ]);
    expect((await me(admin.token)).team?.role).toBe('member');
    expect((await me(member.token)).team?.role).toBe('admin');
  });

  test('the new admin can transfer onward and the old admin no longer can', async () => {
    const { code, admin } = await createTeamWithAdmin(ctx, ADMIN_SLACK, 'team_admin', '디자인팀');
    const member = await signupAndJoin(ctx, MEMBER_SLACK, 'team_member', code, admin.token);
    dataOf(await transfer(admin.token, member.user.id));

    const byOldAdmin = await transfer(admin.token, member.user.id);
    const byNewAdmin = await transfer(member.token, admin.user.id);

    expect(errorCodeOf(byOldAdmin)).toBe('FORBIDDEN');
    expect(rolesOf(dataOf(byNewAdmin))).toEqual([
      ['team_admin', 'admin'],
      ['team_member', 'member'],
    ]);
  });

  test('a member cannot transfer', async () => {
    const { code, admin } = await createTeamWithAdmin(ctx, ADMIN_SLACK, 'team_admin', '디자인팀');
    const member = await signupAndJoin(ctx, MEMBER_SLACK, 'team_member', code, admin.token);

    const res = await transfer(member.token, admin.user.id);

    expect(res.status).toBe(403);
    expect(errorCodeOf(res)).toBe('FORBIDDEN');
  });

  test('the target must be in the same team', async () => {
    const { admin } = await createTeamWithAdmin(ctx, ADMIN_SLACK, 'team_admin', '디자인팀');
    const other = await createTeamWithAdmin(ctx, 'U0000DDDD', 'other_admin', '개발팀');
    const solo = await signupPersonal(ctx, 'U0000EEEE', 'solo_user');

    const otherTeam = await transfer(admin.token, other.admin.user.id);
    const noTeam = await transfer(admin.token, solo.user.id);
    const missing = await transfer(admin.token, 'no-such-user');

    expect(otherTeam.status).toBe(404);
    expect(errorCodeOf(otherTeam)).toBe('NOT_FOUND');
    expect(errorCodeOf(noTeam)).toBe('NOT_FOUND');
    expect(errorCodeOf(missing)).toBe('NOT_FOUND');
    expect((await me(admin.token)).team?.role).toBe('admin');
    expect((await me(other.admin.token)).team?.role).toBe('admin');
  });

  test('transferring to yourself is a validation error', async () => {
    const { admin } = await createTeamWithAdmin(ctx, ADMIN_SLACK, 'team_admin', '디자인팀');

    const res = await transfer(admin.token, admin.user.id);

    expect(res.status).toBe(400);
    expect(errorCodeOf(res)).toBe('VALIDATION');
  });

  test('a user with no team gets NOT_IN_TEAM', async () => {
    const solo = await signupPersonal(ctx, ADMIN_SLACK, 'solo_user');

    const res = await transfer(solo.token, 'whoever');

    expect(errorCodeOf(res)).toBe('NOT_IN_TEAM');
  });
});
