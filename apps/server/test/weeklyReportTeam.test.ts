import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import type { WeeklyReportMemberDetailDto, WeeklyReportSlackDto } from '@deeri/shared';
import {
  call,
  createTeamWithAdmin,
  dataOf,
  errorCodeOf,
  signupAndJoin,
  signupPersonal,
  teamInvariantViolations,
} from './helpers/testApp.js';
import { flush, HOUR, kst } from './helpers/welfare.js';
import {
  addEntry,
  createWeeklyTeam,
  DEADLINE,
  goTo,
  makeProjects,
  mine,
  requestCollection,
  sign,
  STROKES,
  teamView,
  THIS_WEEK,
  WEDNESDAY,
  type WeeklyTeam,
} from './helpers/weeklyReport.js';

let team: WeeklyTeam;
beforeEach(async () => {
  team = await createWeeklyTeam();
});
afterEach(async () => {
  expect(teamInvariantViolations(team.ctx.db)).toEqual([]);
  await team.ctx.app.close();
});

const mgr = () => team.manager.token;
const mem = () => team.member.token;
const iso = (at: number) => new Date(at).toISOString();
const dms = () => team.ctx.sender.notifications.map((dm) => dm.slackId);
const signAll = async () => {
  dataOf(await requestCollection(team.ctx, mgr()));
  for (const token of [mem(), mgr()]) {
    dataOf(await addEntry(team.ctx, token, { projectName: '서명할 일' }));
    dataOf(await sign(team.ctx, token));
  }
};

describe('collecting', () => {
  test('the manager sees everyone, including those with nothing written', async () => {
    dataOf(await requestCollection(team.ctx, mgr()));
    dataOf(await addEntry(team.ctx, mem()));
    dataOf(await sign(team.ctx, mem()));

    const dto = await teamView(team.ctx, mgr());

    expect(dto.members.map((m) => [m.nickname, m.status, m.entryCount])).toEqual([
      ['manager_1', 'pending', 0],
      ['member_1', 'signed', 1],
    ]);
    expect(dto).toMatchObject({
      detailReady: false,
      finalReady: false,
      compile: { projects: { total: 1, done: 0 }, kinds: { total: 0, done: 0 }, undecided: 1 },
    });
  });

  test('one member in detail, with the signature; people outside the team are not found', async () => {
    dataOf(await requestCollection(team.ctx, mgr()));
    dataOf(await addEntry(team.ctx, mem()));
    const detail = (userId: string, token = mgr()) =>
      call<WeeklyReportMemberDetailDto>(team.ctx, 'GET', `/weekly-report/admin/member?userId=${userId}`, { token });
    expect(dataOf(await detail(team.member.user.id))).toMatchObject({ strokes: null, entries: [{ projectName: '출입 관리' }] });
    dataOf(await sign(team.ctx, mem()));
    expect(dataOf(await detail(team.member.user.id))).toMatchObject({ strokes: STROKES, member: { status: 'signed' } });

    const outsider = await createTeamWithAdmin(team.ctx, 'U0000EEEE', 'other_admin', '다른팀');
    expect(errorCodeOf(await detail(outsider.admin.user.id))).toBe('WEEKLY_REPORT_NOT_FOUND');
    expect(errorCodeOf(await detail('nope'))).toBe('WEEKLY_REPORT_NOT_FOUND');
  });

  test('only the weekly report manager may use the admin side', async () => {
    const urls: ['GET' | 'PUT' | 'POST' | 'DELETE', string, unknown?][] = [
      ['GET', 'team'],
      ['GET', `member?userId=${team.member.user.id}`],
      ['GET', 'collections'],
      ['POST', 'collections', {}],
      ['GET', 'collections/x'],
      ['GET', 'collections/x/members/y'],
      ['PUT', 'collections/x/deadline', { deadline: iso(DEADLINE) }],
      ['POST', 'collections/x/recall'],
      ['GET', 'compile'],
      ['PUT', 'compile/project', { week: THIS_WEEK, key: 'x', userId: 'x', now: '', next: '', issue: '', source: 'x', done: true }],
      ['PUT', 'compile/summary', { week: THIS_WEEK, kindId: 'x', now: '', next: '', source: 'x', done: true }],
      ['PUT', 'compile/kind', { week: THIS_WEEK, key: 'x', kindId: 'x' }],
      ['GET', 'ledger/detail'],
      ['GET', 'ledger/final'],
      ['GET', 'options'],
      ['PUT', 'projects', { projects: [] }],
      ['PUT', 'kinds', { kinds: [{ id: null, name: 'x' }] }],
      ['GET', 'slack'],
      ['PUT', 'slack', { botToken: 'xoxb-some-token-0000' }],
      ['DELETE', 'slack'],
    ];
    const loner = await signupPersonal(team.ctx, 'U0000CCCC', 'loner');

    for (const [method, path, body] of urls) {
      const as = (token: string) =>
        call(team.ctx, method, `/weekly-report/admin/${path}`, { token, ...(body === undefined ? {} : { body }) });
      expect(errorCodeOf(await as(mem())), `${method} ${path}`).toBe('FORBIDDEN');
      expect(errorCodeOf(await as(loner.token)), `${method} ${path}`).toBe('NOT_IN_TEAM');
    }
    // 팀 관리자라도 주간보고서 관리자가 아니면 안 된다.
    dataOf(await call(team.ctx, 'POST', '/teams/mine/weekly-report-manager', { token: mgr(), body: { userId: team.member.user.id } }));
    expect(errorCodeOf(await call(team.ctx, 'GET', '/weekly-report/admin/team', { token: mgr() }))).toBe('FORBIDDEN');
    expect((await teamView(team.ctx, mem())).members.map((m) => m.nickname)).toEqual(['member_1', 'manager_1']);
  });
});

describe('requesting', () => {
  test('the deadline must be ahead of now and within 31 days', async () => {
    for (const deadline of [iso(WEDNESDAY), iso(WEDNESDAY + 32 * 24 * 3_600_000), '내일', 5]) {
      expect(errorCodeOf(await requestCollection(team.ctx, mgr(), { deadline })), String(deadline)).toBe('VALIDATION');
    }
    expect((await teamView(team.ctx, mgr())).week.collection).toBeNull();
    expect(dms()).toEqual([]);
    dataOf(await requestCollection(team.ctx, mgr(), { deadline: iso(kst(2026, 12, 20, 23, 59)) }));
  });

  test('a deadline chosen for one collection does not carry over to the next week', async () => {
    const moved = iso(kst(2026, 12, 19, 12));
    expect(dataOf(await requestCollection(team.ctx, mgr(), { deadline: moved })).week.collection?.deadline).toBe(moved);
    goTo(team.ctx, kst(2026, 12, 21, 9));
    expect((await mine(team.ctx, mem())).week.collection).toBeNull();
    expect((await mine(team.ctx, mem(), THIS_WEEK)).week.collection?.deadline).toBe(moved);
  });
});

describe('the default deadline', () => {
  test('is Friday at five, and once that has passed the manager has to choose one', async () => {
    expect((await mine(team.ctx, mem())).week.defaultDeadline).toBe(iso(DEADLINE));
    goTo(team.ctx, DEADLINE + HOUR);
    expect(errorCodeOf(await requestCollection(team.ctx, mgr()))).toBe('VALIDATION');
    dataOf(await requestCollection(team.ctx, mgr(), { deadline: iso(DEADLINE + 2 * HOUR) }));
  });
});

describe('slack bot', () => {
  const TOKEN = 'xoxb-weekly-secret-77AB';
  const slackCall = (method: 'GET' | 'PUT' | 'DELETE', body?: unknown) =>
    call<WeeklyReportSlackDto>(team.ctx, method, '/weekly-report/admin/slack', { token: mgr(), ...(body ? { body } : {}) });

  test('its own token is stored encrypted apart from the others and used for requests', async () => {
    expect(dataOf(await slackCall('GET'))).toEqual({ mode: 'default', custom: null });
    expect(dataOf(await slackCall('PUT', { botToken: TOKEN }))).toMatchObject({ mode: 'custom', custom: { tokenMasked: 'xoxb-****-77AB' } });
    expect(team.ctx.slack.verified[0]?.testMessage.text).toBe('✅ Deeri 주간보고서 알림 봇이 연결됐습니다. (픽셀팀)');
    const row = team.ctx.db.prepare('SELECT * FROM weekly_report_team_slack').get();
    expect(JSON.stringify(row)).not.toContain('secret');

    dataOf(await requestCollection(team.ctx, mgr()));
    await flush();
    expect(dms()).toEqual([]);
    expect(team.ctx.slack.sent).toHaveLength(2);

    // 다른 기능의 표로 옮겨 붙인 암호문은 풀리지 않는다.
    team.ctx.db.prepare('INSERT INTO asset_team_slack SELECT * FROM weekly_report_team_slack').run();
    dataOf(await call(team.ctx, 'POST', '/assets/admin/collection', { token: mgr() }));
    await flush();
    expect(team.ctx.slack.sent).toHaveLength(2);

    expect(dataOf(await slackCall('DELETE'))).toEqual({ mode: 'default', custom: null });
  });
});

describe('leaving', () => {
  const rows = (table: string) => Number(team.ctx.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()?.['n']);

  test('unsigned work of this week goes with the person, and the team no longer waits for them', async () => {
    const third = await signupAndJoin(team.ctx, 'U0000CCCC', 'third_one', team.code, mgr());
    goTo(team.ctx, WEDNESDAY + HOUR);
    dataOf(await addEntry(team.ctx, third.token));
    await signAll();
    expect((await teamView(team.ctx, mgr())).week.collection?.state).toBe('active');

    dataOf(await call(team.ctx, 'POST', '/teams/mine/leave', { token: third.token, body: {} }));

    expect(await teamView(team.ctx, mgr())).toMatchObject({ week: { collection: { state: 'ended', total: 2 } }, members: [{}, {}] });
    expect(rows('weekly_report_entries')).toBe(2);
    expect(rows('collection_members')).toBe(2);
  });

  test('when the last person leaves every weekly report row of the team is gone', async () => {
    await makeProjects(team.ctx, mgr(), [{ name: '출입 관리' }]);
    await signAll();
    dataOf(await call(team.ctx, 'PUT', '/weekly-report/admin/slack', { token: mgr(), body: { botToken: 'xoxb-a-b-1234' } }));
    dataOf(await call(team.ctx, 'POST', '/teams/mine/leave', { token: mem(), body: {} }));
    dataOf(await call(team.ctx, 'POST', '/teams/mine/leave', { token: mgr(), body: {} }));

    const tables = team.ctx.db
      .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'weekly_report%'`)
      .all()
      .map((row) => String(row['name']));
    expect(tables).toHaveLength(6);
    expect([...tables, 'collections', 'collection_members'].filter((table) => rows(table) > 0)).toEqual([]);
  });
});
