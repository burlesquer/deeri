import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import type {
  CollectionDetailDto,
  CollectionListDto,
  WeeklyReportCollectionMemberDto,
  WeeklyReportOverviewDto,
  WeeklyReportTeamDto,
} from '@deeri/shared';
import { call, createTeamWithAdmin, dataOf, signupAndJoin } from './helpers/testApp.js';
import { flush, HOUR, kst } from './helpers/welfare.js';
import {
  addEntry,
  createWeeklyTeam,
  DEADLINE,
  goTo,
  ledger,
  mine,
  putEntry,
  sign,
  teamView,
  THIS_WEEK,
  type WeeklyTeam,
} from './helpers/weeklyReport.js';

const BASE = '/weekly-report/admin/collections';
let team: WeeklyTeam;

beforeEach(async () => {
  team = await createWeeklyTeam();
});
afterEach(() => team.ctx.app.close());

const request = (body: object = {}, token = team.manager.token) =>
  call<WeeklyReportTeamDto>(team.ctx, 'POST', BASE, { token, body });
const changeDeadline = (id: string, at: number, token = team.manager.token) =>
  call<WeeklyReportTeamDto>(team.ctx, 'PUT', `${BASE}/${id}/deadline`, {
    token,
    body: { deadline: new Date(at).toISOString() },
  });
const recall = (id: string, token = team.manager.token) =>
  call<WeeklyReportTeamDto>(team.ctx, 'POST', `${BASE}/${id}/recall`, { token });
const started = async (body: object = {}): Promise<string> => dataOf(await request(body)).week.collection?.id ?? '';
const messages = () => team.ctx.sender.notifications.map(({ slackId, text }) => [slackId, text.split('\n')[0]]);
const codeOf = (result: { body: { error: { code: string } | null } }): string | undefined => result.body.error?.code;

describe('before a request', () => {
  test('work can be written but there is nothing to sign, and no ledger yet', async () => {
    const { ctx, member, manager } = team;
    dataOf(await addEntry(ctx, member.token));
    expect(await mine(ctx, member.token)).toMatchObject({ status: null, editable: true, week: { collection: null } });
    expect(codeOf(await sign(ctx, member.token))).toBe('WEEKLY_REPORT_CLOSED');
    expect(await teamView(ctx, manager.token)).toMatchObject({ detailReady: false });
  });
});

describe('requesting', () => {
  test('everyone in the team gets a DM with the default deadline and a badge', async () => {
    const view = dataOf(await request());
    await flush();
    expect(view.week.collection).toMatchObject({
      scope: THIS_WEEK,
      state: 'active',
      total: 2,
      signed: 0,
      deadline: new Date(DEADLINE).toISOString(),
    });
    expect(team.ctx.sender.notifications.map(({ slackId }) => slackId)).toEqual(['U0000AAAA', 'U0000BBBB']);
    expect(team.ctx.sender.notifications[0]?.text).toBe(
      [
        '주간보고서 취합 요청이 왔습니다.',
        'Deeri 앱 > 주간보고서 > 작성에서 이번 주 업무를 확인하고 서명해 주세요.',
        '서명 기한: 2026년 12월 18일 17:00까지 (지나면 자동 서명)',
      ].join('\n'),
    );
    const overview = await call<WeeklyReportOverviewDto>(team.ctx, 'GET', '/weekly-report/overview', {
      token: team.member.token,
    });
    expect(dataOf(overview).badge).toBe(true);
  });

  test('before the deadline it is the same collection, which has to be named', async () => {
    const first = await started();
    expect(codeOf(await request())).toBe('COLLECTION_ACTIVE');
    expect(await started({ replaces: first })).toBe(first);
  });

  test('the deadline may go past this week but not past 31 days, and only the manager may ask', async () => {
    const tooLate = new Date(kst(2027, 1, 17, 0, 0)).toISOString();
    expect(codeOf(await request({ deadline: tooLate }))).toBe('VALIDATION');
    expect(codeOf(await request({}, team.member.token))).toBe('FORBIDDEN');
    const nextWeek = new Date(kst(2026, 12, 22, 12, 0)).toISOString();
    expect(dataOf(await request({ deadline: nextWeek })).week.collection?.deadline).toBe(nextWeek);
  });

  test('the ledger opens once the collection has ended', async () => {
    const { ctx, manager, member } = team;
    dataOf(await addEntry(ctx, member.token));
    await started();
    expect(codeOf(await ledger(ctx, manager.token, 'detail'))).toBe('WEEKLY_REPORT_LEDGER_NOT_READY');
    ctx.clock.advance(DEADLINE - ctx.clock.now());
    expect((await ledger(ctx, manager.token, 'detail')).status).toBe(200);
  });
});

describe('editing after signing', () => {
  test('only undoes my signature, and after the deadline work is locked', async () => {
    const { ctx, manager, member } = team;
    dataOf(await addEntry(ctx, member.token));
    dataOf(await addEntry(ctx, manager.token));
    await started();
    dataOf(await sign(ctx, member.token));
    dataOf(await sign(ctx, manager.token));

    expect(dataOf(await addEntry(ctx, member.token, { projectName: '다른 일' })).status).toBe('pending');
    expect((await mine(ctx, manager.token)).status).toBe('signed');

    dataOf(await sign(ctx, member.token));
    goTo(ctx, DEADLINE + HOUR);
    const locked = await mine(ctx, member.token);
    expect(locked).toMatchObject({ status: 'signed', editable: false });
    const id = locked.entries[0]?.id ?? '';
    expect(codeOf(await addEntry(ctx, member.token))).toBe('WEEKLY_REPORT_LOCKED');
    expect(codeOf(await putEntry(ctx, member.token, id))).toBe('WEEKLY_REPORT_LOCKED');
    expect(codeOf(await call(ctx, 'DELETE', `/weekly-report/entries/${id}`, { token: member.token }))).toBe(
      'WEEKLY_REPORT_LOCKED',
    );
    expect((await mine(ctx, member.token)).status).toBe('signed');
  });

  test('a recalled week is open again until the week ends', async () => {
    const { ctx, member } = team;
    const id = await started();
    dataOf(await recall(id));
    goTo(ctx, DEADLINE + HOUR);
    expect(dataOf(await addEntry(ctx, member.token)).editable).toBe(true);
  });
});

describe('choosing who signs', () => {
  const NEXT_MONDAY = kst(2026, 12, 21, 9, 0);
  const overviewOf = async (token: string) =>
    dataOf(await call<WeeklyReportOverviewDto>(team.ctx, 'GET', '/weekly-report/overview', { token }));
  let id: string;
  beforeEach(async () => {
    const { ctx, member, manager } = team;
    dataOf(await addEntry(ctx, member.token));
    dataOf(await addEntry(ctx, manager.token));
    id = await started();
    dataOf(await sign(ctx, member.token));
    await flush();
    ctx.sender.notifications.length = 0;
  });

  test('in the same collection only the chosen are told; the other signature stays', async () => {
    const { ctx, member, manager } = team;
    ctx.clock.advance(HOUR);
    const view = dataOf(await request({ userIds: [manager.user.id], replaces: id }));
    await flush();

    expect(view.week.collection).toMatchObject({ id, state: 'active', signed: 1, deadline: new Date(DEADLINE).toISOString() });
    expect(view.members.map(({ status, askedAgain }) => [status, askedAgain])).toEqual([
      ['pending', false],
      ['signed', false],
    ]);
    expect(messages()).toEqual([['U0000AAAA', '주간보고서 취합 요청이 왔습니다.']]);

    expect(dataOf(await addEntry(ctx, member.token, { projectName: '다른 일' })).status).toBe('pending');
  });

  test('last week can be requested the same way, and opens its work again', async () => {
    const { ctx, member, manager } = team;
    goTo(ctx, NEXT_MONDAY);
    const again = (body: object) => request({ week: THIS_WEEK, ...body });
    // 그 주의 기본 기한은 이미 지났다.
    expect(codeOf(await again({ userIds: [manager.user.id] }))).toBe('VALIDATION');

    const deadline = new Date(NEXT_MONDAY + 24 * HOUR).toISOString();
    const view = dataOf(await again({ userIds: [manager.user.id], deadline }));
    expect(view.week).toMatchObject({ weekStart: THIS_WEEK, isCurrent: false, collection: { total: 1, signed: 0, state: 'active' } });
    await flush();
    expect(messages()).toEqual([['U0000AAAA', '주간보고서 취합 요청이 왔습니다.']]);
    expect(ctx.sender.notifications[0]?.text).toContain('12월 14일 ~ 12월 18일 업무');

    expect(await overviewOf(manager.token)).toMatchObject({ badge: true });
    // 이번 주를 보고 있어도 서명을 기다리는 주를 안다: 작성 화면이 그 주부터 연다.
    expect(await mine(ctx, manager.token)).toMatchObject({ awaitedWeek: THIS_WEEK, status: null, editable: true });
    expect(await mine(ctx, member.token)).toMatchObject({ awaitedWeek: null });
    dataOf(await addEntry(ctx, manager.token, { projectName: '다른 일' }, THIS_WEEK));
    dataOf(await sign(ctx, manager.token, undefined, THIS_WEEK));
    expect(await overviewOf(manager.token)).toMatchObject({ badge: false });

    // 이번 주 취합은 지난주 취합과 따로다.
    dataOf(await request());
    expect((await teamView(ctx, manager.token, THIS_WEEK)).week.collection).toMatchObject({ id: view.week.collection?.id, signed: 1 });
    // 고르지 않은 사람은 새 취합의 대상이 아니다. 앞 취합의 서명은 남아 있다.
    expect(await mine(ctx, member.token, THIS_WEEK)).toMatchObject({ status: null, editable: false });
    const before = dataOf(await call<CollectionDetailDto>(ctx, 'GET', `${BASE}/${id}`, { token: manager.token }));
    expect(before.members.map(({ status }) => status)).toEqual(['deemed', 'signed']);
  });

  test('only one week is collected at a time, but asking again inside the open one is fine', async () => {
    const { ctx, member, manager } = team;
    goTo(ctx, NEXT_MONDAY);
    const last = { week: THIS_WEEK, deadline: new Date(NEXT_MONDAY + 24 * HOUR).toISOString() };
    const id = await started({ ...last, userIds: [member.user.id] });

    const blocked = await request();
    expect(codeOf(blocked)).toBe('COLLECTION_ACTIVE');
    expect(blocked.body.error?.message).toBe('12월 14일 ~ 12월 18일 취합이 진행 중입니다. 끝난 뒤에 새로 요청해 주세요.');
    expect(await teamView(ctx, manager.token)).toMatchObject({ activeWeek: THIS_WEEK, week: { collection: null } });
    expect(await started({ ...last, userIds: [manager.user.id], replaces: id })).toBe(id);

    // 진행 중인 취합이 끝나면(여기서는 회수) 다른 주를 요청할 수 있다.
    dataOf(await recall(id));
    expect(await teamView(ctx, manager.token)).toMatchObject({ activeWeek: null });
    expect(dataOf(await request()).week.collection).toMatchObject({ scope: '2026-12-21', state: 'active' });
    expect(codeOf(await request(last))).toBe('COLLECTION_ACTIVE');
    expect(await teamView(ctx, manager.token, THIS_WEEK)).toMatchObject({ activeWeek: '2026-12-21' });
  });

  test('a past week is only for those who were in the team then, and a coming week cannot be asked for', async () => {
    const { ctx, member, manager, code } = team;
    goTo(ctx, NEXT_MONDAY);
    const late = await signupAndJoin(ctx, 'U0000DDDD', 'member_2', code, manager.token);
    const again = { week: THIS_WEEK, deadline: new Date(NEXT_MONDAY + 24 * HOUR).toISOString() };
    expect(codeOf(await request({ ...again, userIds: [late.user.id] }))).toBe('VALIDATION');
    dataOf(await request({ ...again, userIds: [member.user.id] }));
    expect((await mine(ctx, late.token, THIS_WEEK)).editable).toBe(false);
    expect(codeOf(await addEntry(ctx, late.token, {}, THIS_WEEK))).toBe('WEEKLY_REPORT_LOCKED');
    expect(codeOf(await request({ ...again, week: '2026-12-28' }))).toBe('VALIDATION');
  });
});

describe('managing a collection', () => {
  test('a new deadline keeps signatures and tells only those who have not signed', async () => {
    const { ctx, member } = team;
    dataOf(await addEntry(ctx, member.token));
    const id = await started();
    dataOf(await sign(ctx, member.token));
    await flush();
    ctx.sender.notifications.length = 0;

    const view = dataOf(await changeDeadline(id, DEADLINE + HOUR));
    await flush();
    expect(view.week.collection).toMatchObject({ signed: 1, deadline: new Date(DEADLINE + HOUR).toISOString() });
    expect(messages()).toEqual([['U0000AAAA', '주간보고서 서명 기한이 바뀌었습니다.']]);

    ctx.sender.notifications.length = 0;
    dataOf(await changeDeadline(id, DEADLINE + HOUR));
    await flush();
    expect(messages()).toEqual([]);
  });

  test('recalling removes the signatures, keeps the work and tells everyone', async () => {
    const { ctx, member } = team;
    dataOf(await addEntry(ctx, member.token));
    const id = await started();
    dataOf(await sign(ctx, member.token));
    await flush();
    ctx.sender.notifications.length = 0;

    expect(dataOf(await recall(id)).week.collection).toBeNull();
    await flush();
    expect(messages()).toEqual([
      ['U0000AAAA', '주간보고서 취합 요청이 회수됐습니다.'],
      ['U0000BBBB', '주간보고서 취합 요청이 회수됐습니다.'],
    ]);
    const after = await mine(ctx, member.token);
    expect(after).toMatchObject({ status: null });
    expect(after.entries).toHaveLength(1);
    expect(codeOf(await recall(id))).toBe('COLLECTION_CLOSED');
  });

});

describe('looking back', () => {
  test('a past collection shows what was signed then, not what is written now', async () => {
    const { ctx, member, manager } = team;
    dataOf(await addEntry(ctx, member.token));
    const first = await started();
    dataOf(await sign(ctx, member.token));
    goTo(ctx, DEADLINE + HOUR);
    const second = await started({ deadline: new Date(DEADLINE + 24 * HOUR).toISOString() });
    dataOf(await addEntry(ctx, member.token, { projectName: '나중에 더한 일' }));

    const { collections } = dataOf(await call<CollectionListDto>(ctx, 'GET', BASE, { token: manager.token }));
    expect(collections.map(({ id, state, signed }) => [id, state, signed])).toEqual([
      [second, 'active', 0],
      [first, 'ended', 1],
    ]);
    const detail = dataOf(await call<CollectionDetailDto>(ctx, 'GET', `${BASE}/${first}`, { token: manager.token }));
    expect(detail.members.map(({ nickname, status, left }) => [nickname, status, left])).toEqual([
      ['manager_1', 'deemed', false],
      ['member_1', 'signed', false],
    ]);
    const signed = dataOf(
      await call<WeeklyReportCollectionMemberDto>(ctx, 'GET', `${BASE}/${first}/members/${member.user.id}`, {
        token: manager.token,
      }),
    );
    expect(signed.entries.map(({ projectName }) => projectName)).toEqual(['출입 관리']);
    expect(signed.strokes).not.toBeNull();
  });

  test('someone who signed and left keeps their signature and work, marked as left', async () => {
    const { ctx, member, manager } = team;
    dataOf(await addEntry(ctx, member.token));
    const id = await started();
    dataOf(await sign(ctx, member.token));
    dataOf(await call(ctx, 'POST', '/teams/mine/leave', { token: member.token, body: {} }));

    const view = await teamView(ctx, manager.token);
    expect(view.members.map(({ nickname, left, entryCount }) => [nickname, left, entryCount])).toEqual([
      ['manager_1', false, 0],
      ['member_1', true, 1],
    ]);
    const detail = dataOf(await call<CollectionDetailDto>(ctx, 'GET', `${BASE}/${id}`, { token: manager.token }));
    expect(detail.members[1]).toMatchObject({ nickname: 'member_1', status: 'signed', left: true });
  });
});

describe('teams are kept apart', () => {
  test('the manager of another team cannot see or touch a collection', async () => {
    const { ctx, member } = team;
    const id = await started();
    const other = await createTeamWithAdmin(ctx, 'U0000CCCC', 'manager_2', '다른팀');
    const token = other.admin.token;

    const answers = [
      await call(ctx, 'GET', `${BASE}/${id}`, { token }),
      await call(ctx, 'GET', `${BASE}/${id}/members/${member.user.id}`, { token }),
      await changeDeadline(id, DEADLINE + HOUR, token),
      await recall(id, token),
    ];
    expect(answers.map(codeOf)).toEqual(Array(4).fill('COLLECTION_NOT_FOUND'));
    expect(dataOf(await call<CollectionListDto>(ctx, 'GET', BASE, { token })).collections).toEqual([]);
    expect((await teamView(ctx, team.manager.token)).week.collection).toMatchObject({ id, state: 'active' });
  });

  test('a team member who is not the manager cannot manage collections', async () => {
    const id = await started();
    const { token } = team.member;
    const answers = [
      await call(team.ctx, 'GET', BASE, { token }),
      await call(team.ctx, 'GET', `${BASE}/${id}`, { token }),
      await changeDeadline(id, DEADLINE + HOUR, token),
      await recall(id, token),
    ];
    expect(answers.map(codeOf)).toEqual(Array(4).fill('FORBIDDEN'));
  });
});
