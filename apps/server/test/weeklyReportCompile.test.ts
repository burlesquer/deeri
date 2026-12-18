import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { WEEKLY_REPORT_LIMITS, type WeeklyReportCompileDto } from '@deeri/shared';
import { createTeamWithAdmin, dataOf, errorCodeOf, teamInvariantViolations } from './helpers/testApp.js';
import { kst } from './helpers/welfare.js';
import {
  addEntry,
  compile,
  compileAll,
  createWeeklyTeam,
  goTo,
  makeProjects,
  mine,
  options,
  putCompile,
  putEntry,
  putKinds,
  putProjects,
  requestCollection,
  SAMPLE_KINDS,
  teamView,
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
const add = async (overrides: Record<string, unknown>, token = mem()) => {
  const { entries } = dataOf(await addEntry(team.ctx, token, overrides));
  return entries[entries.length - 1]?.id ?? '';
};
const view = (week?: string) => compile(team.ctx, mgr(), week);
const projectOf = (dto: WeeklyReportCompileDto, name: string) => {
  const found = dto.projects.find((project) => project.name === name);
  if (!found) throw new Error(`no project ${name}`);
  return found;
};
const kindIdOf = async (name: string) => (await options(team.ctx, mgr())).kinds.find((kind) => kind.name === name)?.id ?? '';
const summaryOf = (dto: WeeklyReportCompileDto, name: string) => {
  const kindId = dto.kinds.find((kind) => kind.name === name)?.id;
  const found = dto.summaries.find((summary) => summary.kindId === kindId);
  if (!found) throw new Error(`no kind ${name}`);
  return found;
};
const personOf = (dto: WeeklyReportCompileDto, name: string, nickname = 'member_1') => {
  const found = projectOf(dto, name).people.find((person) => person.nickname === nickname);
  if (!found) throw new Error(`no ${nickname} in ${name}`);
  return found;
};
/** 그 프로젝트에서 팀원(member_1)의 글을 고친다. */
const writeProject = async (name: string, overrides: Record<string, unknown> = {}) => {
  const dto = await view();
  const person = personOf(dto, name);
  return putCompile(team.ctx, mgr(), 'project', {
    key: projectOf(dto, name).key,
    userId: person.userId,
    now: '정리',
    next: '',
    source: person.source,
    done: true,
    ...overrides,
  });
};

describe('options', () => {
  test('a new team starts with no projects and no kinds', async () => {
    const other = await createTeamWithAdmin(team.ctx, 'U0000EEEE', 'other_admin', '다른팀');
    expect(await options(team.ctx, other.admin.token)).toEqual({ projects: [], kinds: [] });
  });

  test('every kind can be removed: the projects wait undecided, and the final file waits for them', async () => {
    await makeProjects(team.ctx, mgr(), [{ name: '출입 관리', kind: '개발' }]);
    await add({ projectName: '출입 관리' });

    expect(dataOf(await putKinds(team.ctx, mgr(), []))).toMatchObject({ kinds: [], projects: [{ kindId: null }] });

    expect(await view()).toMatchObject({ kinds: [], summaries: [], projects: [{ name: '출입 관리', kindId: null }] });
    expect(await teamView(team.ctx, mgr())).toMatchObject({ compile: { undecided: 1 }, finalReady: false });
  });

  test('a week that had no kinds takes the first ones made later, however long ago it was', async () => {
    dataOf(await putKinds(team.ctx, mgr(), []));
    await add({ projectName: '출입 관리' });
    goTo(team.ctx, kst(2026, 12, 29, 10));
    const made = dataOf(await putKinds(team.ctx, mgr(), [{ id: null, name: '기획' }])).kinds;

    const past = await view(THIS_WEEK);
    expect(past.kinds).toEqual(made);
    const { key } = projectOf(past, '출입 관리');
    dataOf(await putCompile(team.ctx, mgr(), 'kind', { week: THIS_WEEK, key, kindId: made[0]?.id }));

    // 나중에 지워도 지난 주에 정한 것은 남는다.
    dataOf(await putKinds(team.ctx, mgr(), []));
    expect(projectOf(await view(THIS_WEEK), '출입 관리').kindId).toBe(made[0]?.id);
    expect((await options(team.ctx, mgr())).kinds).toEqual([]);
  });

  test('projects are kept in the order sent; a rename reaches what was written this week only', async () => {
    const ids = await makeProjects(team.ctx, mgr(), [{ name: '출입 관리', kind: '개발' }, { name: '시설 점검' }]);
    await add({ projectId: ids['출입 관리'] });
    goTo(team.ctx, kst(2026, 12, 22, 10));
    await add({ projectId: ids['출입 관리'] });

    const saved = dataOf(
      await putProjects(team.ctx, mgr(), [
        { id: ids['시설 점검'], name: '시설 점검', kindId: null },
        { id: ids['출입 관리'], name: '출입 시스템', kindId: await kindIdOf('운영') },
      ]),
    );

    expect(saved.projects.map((project) => project.name)).toEqual(['시설 점검', '출입 시스템']);
    expect((await mine(team.ctx, mem())).entries[0]?.projectName).toBe('출입 시스템');
    expect(projectOf(await view(), '출입 시스템').kindId).toBe(await kindIdOf('운영'));
    expect((await mine(team.ctx, mem(), THIS_WEEK)).entries[0]?.projectName).toBe('출입 관리');
    expect(projectOf(await view(THIS_WEEK), '출입 관리').kindId).toBe(await kindIdOf('개발'));
  });

  test('ids that are not on the list and repeated names are refused', async () => {
    const other = await createTeamWithAdmin(team.ctx, 'U0000EEEE', 'other_admin', '다른팀');
    const foreign = await makeProjects(team.ctx, other.admin.token, [{ name: '남의 것' }]);
    const foreignKinds = dataOf(await putKinds(team.ctx, other.admin.token, [{ id: null, name: '남의 구분' }])).kinds;
    const ids = await makeProjects(team.ctx, mgr(), [{ name: '가' }]);
    const bad = [
      [{ id: foreign['남의 것'], name: '나', kindId: null }],
      [{ id: null, name: '나', kindId: foreignKinds[0]?.id }],
      [{ id: ids['가'], name: '나', kindId: null }, { id: ids['가'], name: '다', kindId: null }],
      [{ id: null, name: 'Abc', kindId: null }, { id: null, name: 'abc', kindId: null }],
      [{ id: null, name: ' ', kindId: null }],
    ];
    for (const projects of bad) expect(errorCodeOf(await putProjects(team.ctx, mgr(), projects))).toBe('VALIDATION');
    expect(errorCodeOf(await putKinds(team.ctx, mgr(), [{ id: foreignKinds[0]?.id, name: '나' }]))).toBe('VALIDATION');
    expect((await options(team.ctx, mgr())).projects.map((project) => project.name)).toEqual(['가']);
  });

  test('a deleted kind leaves its projects undecided from this week on, and past weeks as they were', async () => {
    await makeProjects(team.ctx, mgr(), [{ name: '출입 관리', kind: '개발' }, { name: '단말 조사', kind: '개발' }]);
    await add({ projectName: '출입 관리' });
    goTo(team.ctx, kst(2026, 12, 22, 10));
    await add({ projectName: '출입 관리' });
    await add({ projectName: '단말 조사' });
    const research = await kindIdOf('연구');
    const key = projectOf(await view(), '단말 조사').key;
    dataOf(await putCompile(team.ctx, mgr(), 'kind', { week: '2026-12-21', key, kindId: research }));
    const operations = await kindIdOf('운영');

    const saved = dataOf(await putKinds(team.ctx, mgr(), [{ id: operations, name: '운영' }, { id: null, name: '디자인' }]));

    expect(saved.kinds.map((kind) => kind.name)).toEqual(['운영', '디자인']);
    expect(saved.projects.map((project) => project.kindId)).toEqual([null, null]);
    expect((await view()).projects.map((project) => project.kindId)).toEqual([null, null]);
    const past = await view(THIS_WEEK);
    expect(past.kinds.find((kind) => kind.id === projectOf(past, '출입 관리').kindId)?.name).toBe('개발');
    // 월요일에 지난주를 정리하다가 새 구분이 필요할 수 있다: 새로 만든 구분은 지난주에서도 고를 수 있다.
    expect(past.kinds.map((kind) => kind.name)).toEqual([...SAMPLE_KINDS, '디자인']);
  });

  test('adding a project to the list takes in what was typed under that name this week', async () => {
    await add({ projectName: '신규 앱' });
    const ids = await makeProjects(team.ctx, mgr(), [{ name: '신규 앱', kind: '개발' }]);

    const dto = await view();

    expect(dto.projects).toHaveLength(1);
    expect(dto.projects[0]).toMatchObject({ direct: false, kindId: await kindIdOf('개발') });
    expect((await mine(team.ctx, mem())).entries[0]?.projectId).toBe(ids['신규 앱']);
  });
});

describe('writing per project', () => {
  beforeEach(async () => {
    await makeProjects(team.ctx, mgr(), [{ name: '시설 점검', kind: '운영' }, { name: '출입 관리', kind: '개발' }]);
  });

  test('projects come in list order, then typed ones; each has its people in order, one text each', async () => {
    await add({ projectName: '새 업무' });
    await add({ projectName: '출입 관리', now: '팀원' });
    await add({ projectName: '출입 관리', now: '관리자' }, mgr());
    await add({ projectName: '시설 점검' });

    const dto = await view();

    expect(dto.projects.map((p) => [p.name, p.direct, p.state])).toEqual([
      ['시설 점검', false, 'todo'],
      ['출입 관리', false, 'todo'],
      ['새 업무', true, 'todo'],
    ]);
    expect(
      projectOf(dto, '출입 관리').people.map((p) => [p.nickname, p.personName, p.entries.map((entry) => entry.now), p.draft, p.state]),
    ).toEqual([
      ['manager_1', 'Name manager', ['관리자'], null, 'todo'],
      ['member_1', 'Name member', ['팀원'], null, 'todo'],
    ]);
    expect(dto.summaries.map((summary) => summary.projectKeys.length)).toEqual([1, 1, 0, 0]);
    expect(summaryOf(dto, '개발').projectKeys).toEqual([projectOf(dto, '출입 관리').key]);
  });

  test('done, then stale when the text changes, and the written text stays', async () => {
    const id = await add({ projectName: '출입 관리' });
    const unfinished = dataOf(await writeProject('출입 관리', { done: false }));
    expect(personOf(unfinished, '출입 관리')).toMatchObject({ state: 'todo', draft: { now: '정리', next: '', issue: '' } });
    expect(projectOf(unfinished, '출입 관리').state).toBe('todo');
    expect(projectOf(dataOf(await writeProject('출입 관리')), '출입 관리').state).toBe('done');

    // 진행률만 바꾼 것은 글이 바뀐 것이 아니다.
    dataOf(await putEntry(team.ctx, mem(), id, { projectName: '출입 관리', progress: 90 }));
    expect(projectOf(await view(), '출입 관리').state).toBe('done');
    dataOf(await putEntry(team.ctx, mem(), id, { projectName: '출입 관리', now: '고침' }));
    expect(projectOf(await view(), '출입 관리').state).toBe('stale');
    expect(personOf(await view(), '출입 관리')).toMatchObject({ state: 'stale', draft: { now: '정리' } });
    expect((await teamView(team.ctx, mgr())).compile.projects).toEqual({ total: 1, done: 0 });

    dataOf(await writeProject('출입 관리'));
    expect(projectOf(await view(), '출입 관리').state).toBe('done');
  });

  test('a project is done only when every person in it is done', async () => {
    await add({ projectName: '출입 관리', now: '팀원' });
    await add({ projectName: '출입 관리', now: '관리자' }, mgr());

    const half = dataOf(await writeProject('출입 관리'));

    expect(projectOf(half, '출입 관리').people.map((person) => person.state)).toEqual(['todo', 'done']);
    expect(projectOf(half, '출입 관리').state).toBe('todo');
    expect((await teamView(team.ctx, mgr())).compile.projects).toEqual({ total: 1, done: 0 });
    const { userId, source } = personOf(half, '출입 관리', 'manager_1');
    const all = dataOf(await writeProject('출입 관리', { userId, source, now: '관리자 글 고침' }));
    expect(projectOf(all, '출입 관리').state).toBe('done');
    // 한 사람의 글이 바뀌면 그 사람의 것만 다시 봐야 한다.
    const mine = (await view()).projects[0]?.people[0]?.entries[0]?.id ?? '';
    dataOf(await putEntry(team.ctx, mgr(), mine, { projectName: '출입 관리', now: '관리자가 고침' }));
    expect(projectOf(await view(), '출입 관리').people.map((person) => person.state)).toEqual(['stale', 'done']);
  });

  test('a person who wrote nothing in the project cannot be written for', async () => {
    await add({ projectName: '출입 관리' });
    expect(errorCodeOf(await writeProject('출입 관리', { userId: team.manager.user.id }))).toBe('WEEKLY_REPORT_NOT_FOUND');
  });

  test('long Korean texts fit, longer ones and unknown keys are refused', async () => {
    await add({ projectName: '출입 관리' });
    const long = '가'.repeat(WEEKLY_REPORT_LIMITS.compileTextMax);
    dataOf(await writeProject('출입 관리', { now: long, next: long }));
    expect(errorCodeOf(await writeProject('출입 관리', { now: `${long}가` }))).toBe('VALIDATION');
    expect(errorCodeOf(await writeProject('출입 관리', { key: 'project:nope' }))).toBe('WEEKLY_REPORT_NOT_FOUND');
    expect(errorCodeOf(await writeProject('출입 관리', { week: '2026-12-21' }))).toBe('VALIDATION');
  });

  test('another team sees nothing of it', async () => {
    const other = await createTeamWithAdmin(team.ctx, 'U0000EEEE', 'other_admin', '다른팀');
    await add({ projectName: '출입 관리' });
    const { key } = projectOf(await view(), '출입 관리');
    const { userId, source } = personOf(await view(), '출입 관리');

    expect((await compile(team.ctx, other.admin.token)).projects).toEqual([]);
    for (const [what, body] of [
      ['project', { key, userId, now: '', next: '', source, done: true }],
      ['kind', { key, kindId: await kindIdOf('개발') }],
    ] as const) {
      expect(errorCodeOf(await putCompile(team.ctx, other.admin.token, what, body))).toBe('WEEKLY_REPORT_NOT_FOUND');
    }
  });
});

describe('summary per kind', () => {
  const writeSummary = async (kind: string, overrides: Record<string, unknown> = {}) => {
    const summary = summaryOf(await view(), kind);
    return putCompile(team.ctx, mgr(), 'summary', {
      kindId: summary.kindId,
      now: '요약',
      next: '',
      source: summary.source,
      done: true,
      ...overrides,
    });
  };

  beforeEach(async () => {
    await makeProjects(team.ctx, mgr(), [{ name: '출입 관리', kind: '개발' }, { name: '시설 점검', kind: '운영' }]);
    await add({ projectName: '출입 관리' });
    await add({ projectName: '시설 점검' });
  });

  test('what the team wrote is what the summary stands on: a changed entry makes the summary of its kind stale, and only that one', async () => {
    dataOf(await writeProject('출입 관리'));
    dataOf(await writeSummary('개발'));
    dataOf(await writeSummary('운영'));
    expect((await teamView(team.ctx, mgr())).compile).toEqual({
      projects: { total: 2, done: 1 },
      kinds: { total: 2, done: 2 },
      undecided: 0,
    });

    // 관리자가 사람별로 고친 글은 통합 요약의 바탕이 아니다.
    expect(summaryOf(dataOf(await writeProject('출입 관리', { now: '다시 정리' })), '개발').state).toBe('done');
    const id = personOf(await view(), '출입 관리').entries[0]?.id ?? '';
    dataOf(await putEntry(team.ctx, mem(), id, { projectName: '출입 관리', now: '팀원이 고침' }));
    const dto = await view();

    expect(summaryOf(dto, '개발')).toMatchObject({ state: 'stale', draft: { now: '요약', next: '' } });
    expect(summaryOf(dto, '운영').state).toBe('done');
  });

  test('a project can move to another kind for this week only, and only to one that exists', async () => {
    dataOf(await writeSummary('개발'));
    dataOf(await writeSummary('운영'));
    const key = projectOf(await view(), '출입 관리').key;

    const dto = dataOf(await putCompile(team.ctx, mgr(), 'kind', { key, kindId: await kindIdOf('운영') }));

    expect(summaryOf(dto, '운영')).toMatchObject({ state: 'stale' });
    expect(summaryOf(dto, '운영').projectKeys).toHaveLength(2);
    expect(summaryOf(dto, '개발').projectKeys).toEqual([]);
    expect(errorCodeOf(await putCompile(team.ctx, mgr(), 'kind', { key, kindId: 'nope' }))).toBe('WEEKLY_REPORT_NOT_FOUND');
    expect(errorCodeOf(await writeSummary('개발', { kindId: 'nope' }))).toBe('WEEKLY_REPORT_NOT_FOUND');
    goTo(team.ctx, kst(2026, 12, 22, 10));
    await add({ projectName: '출입 관리' });
    expect(projectOf(await view(), '출입 관리').kindId).toBe(await kindIdOf('개발'));
  });
});

describe('projects typed in by hand', () => {
  beforeEach(async () => {
    await makeProjects(team.ctx, mgr(), [{ name: '출입 관리', kind: '개발' }]);
    await add({ projectName: '출입 관리', now: '목록' });
    await add({ projectName: '새 업무', now: '새' });
    await add({ projectName: '옛 업무', now: '옛' });
  });

  test('the same name in another case is one project', async () => {
    await add({ projectName: 'New App' });
    await add({ projectName: 'new app' }, mgr());
    expect((await view()).projects.filter((project) => project.name.toLowerCase() === 'new app')).toHaveLength(1);
  });

  test('stands on its own like any other project: there is nothing to place', async () => {
    const dto = await view();

    expect(dto.projects.map((project) => [project.name, project.direct])).toEqual([
      ['출입 관리', false],
      ['새 업무', true],
      ['옛 업무', true],
    ]);
    expect(dto.projects.every((project) => !('placement' in project))).toBe(true);
    expect((await teamView(team.ctx, mgr())).compile).toMatchObject({ projects: { total: 3 }, undecided: 2 });
    const { key } = projectOf(dto, '새 업무');
    expect((await putCompile(team.ctx, mgr(), 'placement' as 'kind', { key, mode: 'exclude' })).status).toBe(404);
  });

  test('putting it on the list in the settings keeps what was written about it', async () => {
    dataOf(await putCompile(team.ctx, mgr(), 'kind', { key: projectOf(await view(), '새 업무').key, kindId: await kindIdOf('연구') }));
    dataOf(await writeProject('새 업무'));
    const listed = (await options(team.ctx, mgr())).projects;

    dataOf(await putProjects(team.ctx, mgr(), [...listed, { id: null, name: '새 업무', kindId: null }]));

    expect(projectOf(await view(), '새 업무')).toMatchObject({ direct: false, state: 'done', kindId: await kindIdOf('연구') });
    expect(personOf(await view(), '새 업무').draft).toMatchObject({ now: '정리' });
  });
});

test('everything compiled: both files are ready once the collection has ended', async () => {
  await add({ projectName: '출입 관리' });
  await compileAll(team.ctx, mgr());
  expect(await teamView(team.ctx, mgr())).toMatchObject({ detailReady: false, finalReady: false });
  dataOf(await requestCollection(team.ctx, mgr()));
  expect(await teamView(team.ctx, mgr())).toMatchObject({ detailReady: false, finalReady: false });
  goTo(team.ctx, kst(2026, 12, 18, 18));
  expect(await teamView(team.ctx, mgr())).toMatchObject({ detailReady: true, finalReady: true });
  goTo(team.ctx, kst(2026, 12, 22, 10));
  expect(await teamView(team.ctx, mgr(), THIS_WEEK)).toMatchObject({ finalReady: true });
  expect(await teamView(team.ctx, mgr())).toMatchObject({ detailReady: false, finalReady: false });
});
