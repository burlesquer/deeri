import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import {
  WEEKLY_REPORT_LIMITS,
  type WeeklyReportMineDto,
  type WeeklyReportOverviewDto,
  type WeeklyReportPreviousDto,
  type WeeklyReportSignatureDto,
  type WeeklyReportStatusDto,
} from '@deeri/shared';
import {
  call,
  createTeamWithAdmin,
  dataOf,
  errorCodeOf,
  signupAndJoin,
  signupPersonal,
  teamInvariantViolations,
} from './helpers/testApp.js';
import { DAY, HOUR, kst } from './helpers/welfare.js';
import {
  addEntry,
  createWeeklyTeam,
  DEADLINE,
  goTo,
  LAST_WEEK,
  makeProjects,
  mine,
  NEXT_WEEK,
  putEntry,
  putProjects,
  requestCollection,
  sign,
  STROKES,
  THIS_WEEK,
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
const get = <T>(url: string, token: string) => call<T>(team.ctx, 'GET', `/weekly-report${url}`, { token });
const remove = (id: string, token: string) =>
  call<WeeklyReportMineDto>(team.ctx, 'DELETE', `/weekly-report/entries/${id}`, { token });
const importFrom = (body: object, token = mem()) =>
  call<WeeklyReportMineDto>(team.ctx, 'POST', '/weekly-report/import', { token, body });
const previous = async () => dataOf(await get<WeeklyReportPreviousDto>('/previous', mem()));

describe('writing entries', () => {
  test('an empty week: nothing to sign yet, editable, with the default deadline', async () => {
    const dto = await mine(team.ctx, mem());

    expect(dto).toEqual({
      week: {
        weekStart: THIS_WEEK,
        weekEnd: '2026-12-18',
        isCurrent: true,
        collection: null,
        defaultDeadline: new Date(DEADLINE).toISOString(),
      },
      managerNickname: 'manager_1',
      projects: [],
      entries: [],
      fingerprint: expect.any(String),
      status: null,
      signedAt: null,
      editable: true,
      askedAgain: false,
      awaitedWeek: null,
    });
  });

  test('a member adds, edits and deletes entries; the same project may appear twice', async () => {
    const ids = await makeProjects(team.ctx, mgr(), [{ name: '출입 관리', kind: '개발' }, { name: '시설 점검' }]);
    const first = dataOf(await addEntry(team.ctx, mem(), { projectId: ids['출입 관리'], projectName: '무시' }));
    expect(first.entries).toEqual([
      {
        id: expect.any(String),
        projectId: ids['출입 관리'],
        projectName: '출입 관리',
        now: ' - 조회 화면 추가',
        next: ' - 현장 시험',
        status: 'doing',
        progress: 70,
        issue: '',
      },
    ]);
    expect(first.projects.map((project) => project.name)).toEqual(['출입 관리', '시설 점검']);
    const second = dataOf(await addEntry(team.ctx, mem(), { projectId: ids['출입 관리'], now: '둘째' }));
    expect(second.entries.map((entry) => entry.now)).toEqual([' - 조회 화면 추가', '둘째']);

    const id = second.entries[0]?.id ?? '';
    const edited = dataOf(await putEntry(team.ctx, mem(), id, { projectName: '직접 쓴 것', progress: null, status: 'done' }));
    expect(edited.entries[0]).toMatchObject({ id, projectId: null, projectName: '직접 쓴 것', progress: null, status: 'done' });

    expect(dataOf(await remove(id, mem())).entries.map((entry) => entry.now)).toEqual(['둘째']);
    expect(new Set([first.fingerprint, second.fingerprint, edited.fingerprint]).size).toBe(3);
  });

  test('a typed name that is on the list becomes that project', async () => {
    const ids = await makeProjects(team.ctx, mgr(), [{ name: 'Gate App' }]);

    const dto = dataOf(await addEntry(team.ctx, mem(), { projectName: ' gate app ' }));

    expect(dto.entries[0]).toMatchObject({ projectId: ids['Gate App'], projectName: 'Gate App' });
  });

  test('input is validated and a project of another team is refused', async () => {
    const other = await createTeamWithAdmin(team.ctx, 'U0000EEEE', 'other_admin', '다른팀');
    const foreign = await makeProjects(team.ctx, other.admin.token, [{ name: '남의 것' }]);
    const bad: Record<string, unknown>[] = [
      { projectName: ' ' },
      { now: ' \n ', next: '' },
      { now: '가'.repeat(WEEKLY_REPORT_LIMITS.entryTextMax + 1) },
      { progress: 101 },
      { issue: '가'.repeat(WEEKLY_REPORT_LIMITS.issueMax + 1) },
      { projectId: foreign['남의 것'] },
      { projectId: 'nope' },
    ];

    for (const overrides of bad) {
      expect(errorCodeOf(await addEntry(team.ctx, mem(), overrides)), JSON.stringify(overrides).slice(0, 60)).toBe('VALIDATION');
    }
    expect((await mine(team.ctx, mem())).entries).toEqual([]);
  });

  test('there is no limit on entries in one week', async () => {
    for (let i = 0; i < 25; i += 1) dataOf(await addEntry(team.ctx, mem()));

    expect((await mine(team.ctx, mem())).entries).toHaveLength(25);
  });

  test("nobody can touch someone else's entry, and last week's entries cannot be changed", async () => {
    const id = dataOf(await addEntry(team.ctx, mem())).entries[0]?.id ?? '';
    expect(errorCodeOf(await putEntry(team.ctx, mgr(), id))).toBe('WEEKLY_REPORT_NOT_FOUND');
    expect(errorCodeOf(await remove(id, mgr()))).toBe('WEEKLY_REPORT_NOT_FOUND');

    goTo(team.ctx, kst(2026, 12, 21, 9));
    expect(errorCodeOf(await putEntry(team.ctx, mem(), id))).toBe('WEEKLY_REPORT_LOCKED');
    expect((await mine(team.ctx, mem(), THIS_WEEK)).entries).toHaveLength(1);
    expect((await mine(team.ctx, mem(), THIS_WEEK)).editable).toBe(false);
    expect((await mine(team.ctx, mem())).entries).toEqual([]);
  });

  test('an entry of a project that was taken off the list can still be edited as it is', async () => {
    const ids = await makeProjects(team.ctx, mgr(), [{ name: '출입 관리' }]);
    const id = dataOf(await addEntry(team.ctx, mem(), { projectId: ids['출입 관리'] })).entries[0]?.id ?? '';
    dataOf(await putProjects(team.ctx, mgr(), []));

    const dto = dataOf(await putEntry(team.ctx, mem(), id, { projectId: ids['출입 관리'], now: '고침' }));

    expect(dto.entries[0]).toMatchObject({ projectId: ids['출입 관리'], projectName: '출입 관리', now: '고침' });
    expect(errorCodeOf(await addEntry(team.ctx, mem(), { projectId: ids['출입 관리'] }))).toBe('VALIDATION');
  });

  test('week must be a Monday that has come, and a team is needed', async () => {
    for (const week of ['2026-12-15', NEXT_WEEK, '2026-02-30', 'abc']) {
      expect(errorCodeOf(await get(`/mine?week=${week}`, mem())), week).toBe('VALIDATION');
    }
    const loner = await signupPersonal(team.ctx, 'U0000CCCC', 'loner');
    for (const url of ['/overview', '/mine', '/previous', '/signature', '/status']) {
      expect(errorCodeOf(await get(url, loner.token)), url).toBe('NOT_IN_TEAM');
    }
    expect((await call(team.ctx, 'GET', '/weekly-report/mine')).status).toBe(401);
  });
});

describe('bringing last week back', () => {
  const writeLastWeek = async () => {
    goTo(team.ctx, kst(2026, 12, 18, 10));
    dataOf(await addEntry(team.ctx, mem(), { now: '한 일 1', next: '할 일 1', issue: '이슈' }));
    dataOf(await addEntry(team.ctx, mem(), { projectName: '시설 점검', now: '한 일 2', next: '' }));
    goTo(team.ctx, kst(2026, 12, 22, 10));
  };

  test('with nothing before this week it is empty', async () => {
    expect(await previous()).toEqual({ weekStart: null, weekEnd: null, entries: [] });
  });

  test('the plans of last week become what was done this week; what is already there stays', async () => {
    await writeLastWeek();
    dataOf(await addEntry(team.ctx, mem(), { now: '먼저 적은 것' }));
    const last = await previous();
    expect(last).toMatchObject({ weekStart: THIS_WEEK, weekEnd: '2026-12-18' });

    const dto = dataOf(await importFrom({ entryIds: last.entries.map((entry) => entry.id).reverse(), source: 'next' }));

    expect(dto.entries.map(({ now, next, progress, status, issue }) => [now, next, progress, status, issue])).toEqual([
      ['먼저 적은 것', ' - 현장 시험', 70, 'doing', ''],
      ['할 일 1', '', null, 'doing', ''],
    ]);
    const again = dataOf(await importFrom({ entryIds: [last.entries[1]?.id], source: 'now' }));
    expect(again.entries[2]).toMatchObject({ projectName: '시설 점검', now: '한 일 2' });
  });

  test('nothing to bring and an unknown entry are refused as a whole', async () => {
    await writeLastWeek();
    const ids = (await previous()).entries.map((entry) => entry.id);
    expect(errorCodeOf(await importFrom({ entryIds: [ids[1]], source: 'next' }))).toBe('VALIDATION');
    expect(errorCodeOf(await importFrom({ entryIds: [ids[0], 'nope'], source: 'now' }))).toBe('WEEKLY_REPORT_NOT_FOUND');
    expect(errorCodeOf(await importFrom({ entryIds: [ids[0]], source: 'now' }, mgr()))).toBe('WEEKLY_REPORT_NOT_FOUND');
    expect((await mine(team.ctx, mem())).entries).toEqual([]);
  });

  test('a project that is gone from the list comes back as a typed name', async () => {
    const ids = await makeProjects(team.ctx, mgr(), [{ name: '출입 관리' }]);
    dataOf(await addEntry(team.ctx, mem(), { projectId: ids['출입 관리'] }));
    goTo(team.ctx, kst(2026, 12, 22, 10));
    dataOf(await putProjects(team.ctx, mgr(), []));

    const dto = dataOf(await importFrom({ entryIds: [(await previous()).entries[0]?.id], source: 'now' }));

    expect(dto.entries[0]).toMatchObject({ projectId: null, projectName: '출입 관리' });
  });
});

describe('signing', () => {
  beforeEach(async () => {
    dataOf(await requestCollection(team.ctx, mgr()));
  });

  test('signing needs the entries that were on screen', async () => {
    const empty = await mine(team.ctx, mem());
    expect(errorCodeOf(await sign(team.ctx, mem(), empty.fingerprint))).toBe('VALIDATION');
    dataOf(await addEntry(team.ctx, mem()));
    expect(errorCodeOf(await sign(team.ctx, mem(), empty.fingerprint))).toBe('WEEKLY_REPORT_CHANGED');
    expect(
      errorCodeOf(await call(team.ctx, 'POST', '/weekly-report/sign', { token: mem(), body: { strokes: [], fingerprint: 'x' } })),
    ).toBe('VALIDATION');
    expect(errorCodeOf(await get('/signature', mem()))).toBe('WEEKLY_REPORT_NOT_FOUND');

    const signed = dataOf(await sign(team.ctx, mem()));

    expect(signed).toMatchObject({ status: 'signed', signedAt: new Date(team.ctx.clock.now()).toISOString(), editable: true });
    expect(errorCodeOf(await sign(team.ctx, mem()))).toBe('WEEKLY_REPORT_CLOSED');
    const sheet = dataOf(await get<WeeklyReportSignatureDto>(`/signature?week=${THIS_WEEK}`, mem()));
    expect(sheet).toMatchObject({ strokes: STROKES, entries: [{ projectName: '출입 관리' }], week: { weekStart: THIS_WEEK } });
  });

  test.each(['add', 'edit', 'delete', 'import'] as const)('to %s while others are pending takes the signature off', async (how) => {
    goTo(team.ctx, kst(2026, 12, 11, 10));
    dataOf(await addEntry(team.ctx, mem()));
    goTo(team.ctx, kst(2026, 12, 16, 10));
    const id = dataOf(await addEntry(team.ctx, mem())).entries[0]?.id ?? '';
    dataOf(await sign(team.ctx, mem()));

    const change = {
      add: () => addEntry(team.ctx, mem()),
      edit: () => putEntry(team.ctx, mem(), id, { now: '고침' }),
      delete: () => remove(id, mem()),
      import: async () => importFrom({ entryIds: [(await previous()).entries[0]?.id], source: 'now' }),
    }[how];

    expect(dataOf(await change())).toMatchObject({ status: 'pending', signedAt: null, editable: true });
    expect(errorCodeOf(await get('/signature', mem()))).toBe('WEEKLY_REPORT_NOT_FOUND');
  });

  test('a refused change leaves the signature alone', async () => {
    dataOf(await addEntry(team.ctx, mem()));
    dataOf(await sign(team.ctx, mem()));

    expect(errorCodeOf(await addEntry(team.ctx, mem(), { projectId: 'nope' }))).toBe('VALIDATION');

    expect((await mine(team.ctx, mem())).status).toBe('signed');
  });

  test('once everyone has signed it is over; changing my work only asks for my signature again', async () => {
    for (const token of [mem(), mgr()]) {
      dataOf(await addEntry(team.ctx, token));
      dataOf(await sign(team.ctx, token));
    }
    expect(await mine(team.ctx, mem())).toMatchObject({
      status: 'signed',
      editable: true,
      week: { collection: { state: 'ended', signed: 2 } },
    });

    expect(dataOf(await addEntry(team.ctx, mem()))).toMatchObject({
      status: 'pending',
      week: { collection: { state: 'active', signed: 1 } },
    });
    expect((await mine(team.ctx, mgr())).status).toBe('signed');
  });

  test('at the deadline those who did not sign are past it; work can be neither changed nor signed', async () => {
    dataOf(await addEntry(team.ctx, mem()));
    goTo(team.ctx, DEADLINE - 1);
    expect((await mine(team.ctx, mem())).status).toBe('pending');
    goTo(team.ctx, DEADLINE);

    expect(await mine(team.ctx, mem())).toMatchObject({
      status: 'deemed',
      editable: false,
      week: { collection: { state: 'ended' } },
    });
    expect(errorCodeOf(await sign(team.ctx, mem()))).toBe('WEEKLY_REPORT_CLOSED');
    expect(errorCodeOf(await addEntry(team.ctx, mem()))).toBe('WEEKLY_REPORT_LOCKED');
  });
});

describe('overview and status board', () => {
  test('the badge follows the request and my signature', async () => {
    const overview = async (token: string) => dataOf(await get<WeeklyReportOverviewDto>('/overview', token));
    expect(await overview(mem())).toEqual({ isManager: false, managerNickname: 'manager_1', badge: false });
    expect((await overview(mgr())).isManager).toBe(true);

    dataOf(await requestCollection(team.ctx, mgr()));
    expect((await overview(mem())).badge).toBe(true);
    dataOf(await addEntry(team.ctx, mem()));
    dataOf(await sign(team.ctx, mem()));
    expect((await overview(mem())).badge).toBe(false);
    dataOf(await addEntry(team.ctx, mem()));
    expect((await overview(mem())).badge).toBe(true);
    goTo(team.ctx, DEADLINE);
    expect((await overview(mem())).badge).toBe(false);
  });

  test('every member sees what everyone wrote, signed or not, for past weeks too', async () => {
    dataOf(await requestCollection(team.ctx, mgr()));
    dataOf(await addEntry(team.ctx, mem()));
    const board = async (week?: string) =>
      dataOf(await get<WeeklyReportStatusDto>(`/status${week ? `?week=${week}` : ''}`, mem()));

    expect((await board()).members.map((m) => [m.nickname, m.status, m.entryCount, m.entries.length])).toEqual([
      ['manager_1', 'pending', 0, 0],
      ['member_1', 'pending', 1, 1],
    ]);
    goTo(team.ctx, DEADLINE + 5 * DAY);
    expect((await board(THIS_WEEK)).members.map((m) => [m.nickname, m.status, m.entryCount])).toEqual([
      ['manager_1', 'deemed', 0],
      ['member_1', 'deemed', 1],
    ]);
  });

  test('someone who joined later is not listed in the weeks before', async () => {
    const late = await signupAndJoin(team.ctx, 'U0000CCCC', 'late_one', team.code, mgr());
    const names = async (week: string) =>
      dataOf(await get<WeeklyReportStatusDto>(`/status?week=${week}`, mem())).members.map((m) => m.nickname);

    expect(await names(LAST_WEEK)).toEqual(['manager_1', 'member_1']);
    expect(await names(THIS_WEEK)).toEqual(['manager_1', 'member_1', 'late_one']);
    expect((await mine(team.ctx, late.token, LAST_WEEK)).status).toBeNull();
    team.ctx.clock.advance(HOUR);
  });
});
