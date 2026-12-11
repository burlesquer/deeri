import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import type { SessionResult, TeamDto, TeamSearchResult, UserDto } from '@deeri/shared';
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

let ctx: TestContext;
beforeEach(async () => {
  ctx = await createTestApp();
});
afterEach(async () => {
  expect(teamInvariantViolations(ctx.db)).toEqual([]);
  await ctx.app.close();
});

const signup = async (slackId: string, loginId: string, extra: object) =>
  call<SessionResult>(ctx, 'POST', '/auth/signup', {
    body: { verificationToken: await verify(ctx, slackId), loginId, nickname: '닉네임', password: PASSWORD, ...extra },
  });
const me = async (token: string) => dataOf(await call<UserDto>(ctx, 'GET', '/me', { token }));
const mine = async (token: string) => dataOf(await call<TeamDto>(ctx, 'GET', '/teams/mine', { token }));
const search = async (token: string, q: string, page = 1) =>
  dataOf(await call<TeamSearchResult>(ctx, 'GET', `/teams/search?q=${encodeURIComponent(q)}&page=${page}`, { token }));
const updateTeam = (token: string | undefined, body: object) =>
  call<TeamDto>(ctx, 'PUT', '/teams/mine', { ...(token ? { token } : {}), body });

describe('real name on users', () => {
  test('is required at signup, trimmed, and returned in UserDto', async () => {
    const missing = await signup('U0000AAAA', 'no_name', {});
    const given = await signup('U0000AAAA', 'has_name', { name: '  홍길동 ' });

    expect(errorCodeOf(missing)).toBe('VALIDATION');
    expect(dataOf(given).user).toMatchObject({ nickname: '닉네임', name: '홍길동' });
    expect((await me(dataOf(given).token)).name).toBe('홍길동');
    expect(ctx.db.prepare('SELECT name FROM users').all()).toEqual([{ name: '홍길동' }]);
  });

  test.each([['가'], ['가'.repeat(21)], ['홍길동1'], ['홍_길동'], ['<b>홍</b>'], ['   ']])(
    'rejects %j as a name',
    async (name) => {
      expect(errorCodeOf(await signup('U0000AAAA', 'bad_name', { name }))).toBe('VALIDATION');
      expect(ctx.db.prepare('SELECT COUNT(*) AS n FROM users').get()).toEqual({ n: 0 });
    },
  );

  test.each([['남궁 민수'], ["Mary-Jane O'Neil"], ['Dr. Kim'], ['가나']])('accepts %j as a name', async (name) => {
    expect(dataOf(await signup('U0000AAAA', 'good_name', { name })).user.name).toBe(name);
  });

  test('PUT /me/profile sets nickname and name together; both are required', async () => {
    const user = await signupPersonal(ctx, 'U0000AAAA', 'someone_1', '처음', '김처음');
    const put = (body: object) => call<UserDto>(ctx, 'PUT', '/me/profile', { token: user.token, body });

    expect(errorCodeOf(await put({ nickname: '바뀜' }))).toBe('VALIDATION');
    expect(errorCodeOf(await put({ name: '김바뀜' }))).toBe('VALIDATION');
    expect(errorCodeOf(await put({ nickname: '바뀜', name: '1' }))).toBe('VALIDATION');
    expect(await me(user.token)).toMatchObject({ nickname: '처음', name: '김처음' });

    expect(dataOf(await put({ nickname: ' 바뀜 ', name: ' 김바뀜 ' }))).toMatchObject({ nickname: '바뀜', name: '김바뀜' });
    expect(await me(user.token)).toMatchObject({ nickname: '바뀜', name: '김바뀜', loginId: 'someone_1' });
  });

  test('a user from before real names has null until they edit their profile', async () => {
    const user = await signupPersonal(ctx, 'U0000AAAA', 'old_timer');
    ctx.db.prepare('UPDATE users SET name = NULL').run();

    expect((await me(user.token)).name).toBeNull();

    dataOf(await call(ctx, 'PUT', '/me/profile', { token: user.token, body: { nickname: '옛사람', name: '박옛날' } }));
    expect((await me(user.token)).name).toBe('박옛날');
  });

  test('teammates see each other\'s names; join requests and team search do not carry names', async () => {
    const { code, admin } = await createTeamWithAdmin(ctx, 'U0000AAAA', 'team_admin', '디자인팀');
    const member = await signupAndJoin(ctx, 'U0000BBBB', 'team_member', code, admin.token);
    const asker = await signupPersonal(ctx, 'U0000CCCC', 'asker_one', '요청자', '비밀이름');
    dataOf(await call(ctx, 'POST', '/teams/join', { token: asker.token, body: { teamCode: code } }));
    ctx.db.prepare(`UPDATE users SET name = NULL WHERE id = ?`).run(member.user.id);

    const asAdmin = await mine(admin.token);
    const found = await search(asker.token, '디자인');

    expect(asAdmin.members.map((m) => [m.nickname, m.name])).toEqual([
      ['team_admin', 'Name team admin'],
      ['team_member', null],
    ]);
    expect((await mine(member.token)).members.map((m) => m.name)).toEqual(['Name team admin', null]);
    expect(asAdmin.joinRequests).toHaveLength(1);
    expect(Object.keys(asAdmin.joinRequests[0] ?? {}).sort()).toEqual([
      'character', 'nickname', 'requestedAt', 'slackId', 'userId',
    ]);
    expect(JSON.stringify(asAdmin.joinRequests)).not.toContain('비밀이름');
    expect(JSON.stringify(found)).not.toContain('Name team admin');
  });
});

describe('department on teams', () => {
  const create = (token: string, body: object) => call<TeamDto>(ctx, 'POST', '/teams/create', { token, body });

  test('POST /teams/create needs a department and a name, and returns both', async () => {
    const user = await signupPersonal(ctx, 'U0000AAAA', 'founder_01');

    expect(errorCodeOf(await create(user.token, { name: '분석1팀' }))).toBe('VALIDATION');
    expect(errorCodeOf(await create(user.token, { department: '가', name: '분석1팀' }))).toBe('VALIDATION');
    expect(errorCodeOf(await create(user.token, { department: '가'.repeat(31), name: '분석1팀' }))).toBe('VALIDATION');
    expect(ctx.db.prepare('SELECT COUNT(*) AS n FROM teams').get()).toEqual({ n: 0 });

    const team = dataOf(await create(user.token, { department: ' 보안연구소 ', name: '분석1팀' }));

    expect(team).toMatchObject({ department: '보안연구소', name: '분석1팀' });
    expect((await me(user.token)).team).toMatchObject({ department: '보안연구소', name: '분석1팀', role: 'admin' });
    expect((await mine(user.token)).department).toBe('보안연구소');
  });

  test('a pending join request shows the team\'s department', async () => {
    const { code } = await createTeamWithAdmin(ctx, 'U0000AAAA', 'team_admin', '분석1팀', '보안연구소');
    const asker = await signupPersonal(ctx, 'U0000BBBB', 'asker_one');

    const res = await call<UserDto>(ctx, 'POST', '/teams/join', { token: asker.token, body: { teamCode: code } });

    expect(dataOf(res).pendingJoin).toMatchObject({ teamDepartment: '보안연구소', teamName: '분석1팀' });
    expect((await me(asker.token)).pendingJoin).toMatchObject({ teamDepartment: '보안연구소' });
  });

  test('a team from before departments has an empty one', async () => {
    const { admin } = await createTeamWithAdmin(ctx, 'U0000AAAA', 'team_admin', '옛팀');
    ctx.db.prepare(`UPDATE teams SET department = ''`).run();

    expect((await mine(admin.token)).department).toBe('');
    expect((await me(admin.token)).team?.department).toBe('');
    expect((await search(admin.token, '옛팀')).items[0]).toMatchObject({ department: '', name: '옛팀' });
  });
});

describe('PUT /teams/mine', () => {
  const BODY = { department: '보안연구소', name: '분석1팀' };

  test('the team admin renames department and team; everyone in the team sees it', async () => {
    const { code, admin, team } = await createTeamWithAdmin(ctx, 'U0000AAAA', 'team_admin', '옛팀');
    const member = await signupAndJoin(ctx, 'U0000BBBB', 'team_member', code, admin.token);

    const res = await updateTeam(admin.token, { department: ' 보안연구소 ', name: ' 분석1팀 ' });

    expect(res.status).toBe(200);
    expect(dataOf(res)).toMatchObject({ id: team.id, department: '보안연구소', name: '분석1팀', code });
    expect(dataOf(res).members).toHaveLength(2);
    expect((await me(member.token)).team).toMatchObject({ department: '보안연구소', name: '분석1팀', code });
    expect(ctx.db.prepare('SELECT department, name, code FROM teams').all()).toEqual([
      { department: '보안연구소', name: '분석1팀', code },
    ]);
  });

  test('needs a session, a team and the admin role', async () => {
    const { code, admin } = await createTeamWithAdmin(ctx, 'U0000AAAA', 'team_admin', '옛팀');
    const member = await signupAndJoin(ctx, 'U0000BBBB', 'team_member', code, admin.token);
    const loner = await signupPersonal(ctx, 'U0000CCCC', 'loner_one');

    const anonymous = await updateTeam(undefined, BODY);
    const asMember = await updateTeam(member.token, BODY);
    const asLoner = await updateTeam(loner.token, BODY);

    expect(anonymous.status).toBe(401);
    expect(asMember.status).toBe(403);
    expect(errorCodeOf(asMember)).toBe('FORBIDDEN');
    expect(errorCodeOf(asLoner)).toBe('NOT_IN_TEAM');
    expect(ctx.db.prepare('SELECT name FROM teams').all()).toEqual([{ name: '옛팀' }]);
  });

  test('the welfare manager who is not the team admin cannot rename; after a transfer the new admin can', async () => {
    const { code, admin } = await createTeamWithAdmin(ctx, 'U0000AAAA', 'team_admin', '옛팀');
    const member = await signupAndJoin(ctx, 'U0000BBBB', 'team_member', code, admin.token);
    dataOf(await call(ctx, 'POST', '/teams/mine/welfare-manager', { token: admin.token, body: { userId: member.user.id } }));
    expect(errorCodeOf(await updateTeam(member.token, BODY))).toBe('FORBIDDEN');

    dataOf(await call(ctx, 'POST', '/teams/mine/transfer', { token: admin.token, body: { userId: member.user.id } }));

    expect(errorCodeOf(await updateTeam(admin.token, BODY))).toBe('FORBIDDEN');
    expect(dataOf(await updateTeam(member.token, BODY)).name).toBe('분석1팀');
  });

  test('validates both fields', async () => {
    const { admin } = await createTeamWithAdmin(ctx, 'U0000AAAA', 'team_admin', '옛팀');

    for (const body of [{ name: '분석1팀' }, { department: '보안연구소' }, { department: '', name: '분석1팀' }, { department: '보안연구소', name: '가' }]) {
      expect(errorCodeOf(await updateTeam(admin.token, body))).toBe('VALIDATION');
    }
  });

  test('team names are not unique: two teams may share department and name (the code tells them apart)', async () => {
    const first = await createTeamWithAdmin(ctx, 'U0000AAAA', 'admin_one', '분석1팀', '보안연구소');
    const second = await createTeamWithAdmin(ctx, 'U0000BBBB', 'admin_two', '다른팀', '다른본부');

    expect((await updateTeam(second.admin.token, BODY)).status).toBe(200);

    const found = await search(first.admin.token, '분석1팀');
    expect(found.total).toBe(2);
    expect(new Set(found.items.map((t) => t.id))).toEqual(new Set([first.team.id, second.team.id]));
  });
});

describe('GET /teams/search by department or team name', () => {
  let token: string;
  let ids: Record<string, string>;
  beforeEach(async () => {
    const a = await createTeamWithAdmin(ctx, 'U0000AAAA', 'admin_aa', '분석1팀', '보안연구소');
    const b = await createTeamWithAdmin(ctx, 'U0000BBBB', 'admin_bb', '보안관제팀', '인프라본부');
    const c = await createTeamWithAdmin(ctx, 'U0000CCCC', 'admin_cc', 'Design_100%', 'R&D Center');
    const d = await createTeamWithAdmin(ctx, 'U0000DDDD', 'admin_dd', '옛팀');
    ctx.db.prepare(`UPDATE teams SET department = '' WHERE id = ?`).run(d.team.id);
    token = a.admin.token;
    ids = { a: a.team.id, b: b.team.id, c: c.team.id, d: d.team.id };
  });
  const idsFor = async (q: string) => (await search(token, q)).items.map((t) => t.id);

  test('matches the query against the department or the team name, case-insensitively', async () => {
    expect(new Set(await idsFor('보안'))).toEqual(new Set([ids['a'], ids['b']]));
    expect(await idsFor('연구소')).toEqual([ids['a']]);
    expect(await idsFor('r&d')).toEqual([ids['c']]);
    expect(await idsFor('design')).toEqual([ids['c']]);
    expect(await idsFor('옛팀')).toEqual([ids['d']]);
    expect(await idsFor('없는이름')).toEqual([]);
  });

  test('results carry the department and are ordered by department, then name', async () => {
    const found = await search(token, '보안');

    expect(found.items.map((t) => [t.department, t.name, t.memberCount])).toEqual([
      ['보안연구소', '분석1팀', 1],
      ['인프라본부', '보안관제팀', 1],
    ]);
    expect(found).toMatchObject({ total: 2, page: 1, pageCount: 1 });
  });

  test('LIKE wildcards in the query are plain characters for both fields', async () => {
    expect(await idsFor('%')).toEqual([ids['c']]);
    expect(await idsFor('_')).toEqual([ids['c']]);
    expect(await idsFor('100%')).toEqual([ids['c']]);
    expect(await idsFor('\\')).toEqual([]);
  });

  test('the team code still cannot be searched, and paging counts department matches', async () => {
    const code = String(ctx.db.prepare('SELECT code FROM teams WHERE id = ?').get(ids['a'] ?? '')?.['code']);
    expect(await idsFor(code)).toEqual([]);

    for (let i = 0; i < 7; i += 1) {
      await createTeamWithAdmin(ctx, `U0000EEE${i}`, `extra_admin_${i}`, `지원${i}팀`, '경영지원실');
    }
    const first = await search(token, '경영지원');
    const second = await search(token, '경영지원', 2);
    const beyond = await search(token, '경영지원', 9);

    expect(first).toMatchObject({ total: 7, page: 1, pageSize: 6, pageCount: 2 });
    expect(first.items).toHaveLength(6);
    expect(second.items.map((t) => t.name)).toEqual(['지원6팀']);
    expect(beyond.page).toBe(2);
  });
});
