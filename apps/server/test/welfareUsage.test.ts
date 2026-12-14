import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import type {
  WelfareAlarmsDto,
  WelfareCalendarDto,
  WelfareOverviewDto,
  WelfareSummaryDto,
  WelfareTransactionsDto,
} from '@deeri/shared';
import { call, dataOf, errorCodeOf, item, teamInvariantViolations } from './helpers/testApp.js';
import {
  countRows,
  createWelfareTeam,
  DAY,
  reportFailure,
  setPrevBalance,
  upload,
  type WelfareTeam,
} from './helpers/welfare.js';

let team: WelfareTeam;
beforeEach(async () => {
  team = await createWelfareTeam();
});
afterEach(async () => {
  expect(teamInvariantViolations(team.ctx.db)).toEqual([]);
  await team.ctx.app.close();
});

const get = async <T>(url: string, token = team.member.token) =>
  dataOf(await call<T>(team.ctx, 'GET', url, { token }));
const transactions = (query = '') => get<WelfareTransactionsDto>(`/welfare/transactions${query}`);
const summary = (token = team.member.token) => get<WelfareSummaryDto>('/welfare/summary', token);
const overview = () => get<WelfareOverviewDto>('/welfare/overview');
/** 팀원의 PC가 한 달 치 내역을 올린다. */
const collect = async (items: ReturnType<typeof item>[], month = '2026-06') =>
  dataOf(await upload(team.ctx, team.member.token, items, month));
/** 지난 달들의 (이미 확인한) 내역은 직접 넣는다. */
const insertOld = (approvalNo: string, date: string, amount: number, userId = team.member.user.id) =>
  team.ctx.db
    .prepare(
      `INSERT INTO welfare_transactions
         (user_id, team_id, approval_no, date, merchant, amount, first_seen_at, acknowledged_at)
       VALUES (?, ?, ?, ?, '가게', ?, 1, 1)`,
    )
    .run(userId, team.teamId, approvalNo, date, amount);
const ids = (items: { id: string }[]) => items.map((i) => i.id);

describe('collecting transactions', () => {
  test('items seen for the first time are new until acknowledged', async () => {
    await collect([item('A1', '2026-06-03', 12_000, '김밥천국', '음식점')]);

    const first = await transactions();
    expect(first.newItems).toEqual([
      { id: '2026-06-03:A1', date: '2026-06-03', merchant: '김밥천국', amount: 12_000, category: '음식점' },
    ]);
    expect((await overview()).badges.transactions).toBe(true);

    const ack = await call(team.ctx, 'POST', '/welfare/transactions/ack', { token: team.member.token });
    expect(dataOf(ack)).toEqual({ ok: true });
    const after = await transactions();
    expect(after.newItems).toEqual([]);
    expect(ids(after.items)).toEqual(['2026-06-03:A1']);
    expect((await overview()).badges.transactions).toBe(false);
  });

  test('a later collect keeps acknowledged items acknowledged and flags only the additions', async () => {
    await collect([item('A1', '2026-06-03', 12_000)]);
    await call(team.ctx, 'POST', '/welfare/transactions/ack', { token: team.member.token });
    team.ctx.clock.advance(DAY / 24);

    await collect([item('A1', '2026-06-03', 12_000), item('A2', '2026-06-14', 5_000)]);

    const result = await transactions();
    expect(ids(result.newItems)).toEqual(['2026-06-14:A2']);
    expect(ids(result.items)).toEqual(['2026-06-14:A2', '2026-06-03:A1']);
    expect(result.total).toBe(17_000);
  });

  test('acknowledging is per user', async () => {
    await collect([item('A1', '2026-06-03', 12_000)]);

    await call(team.ctx, 'POST', '/welfare/transactions/ack', { token: team.manager.token });

    expect(ids((await transactions()).newItems)).toEqual(['2026-06-03:A1']);
    expect((await get<WelfareTransactionsDto>('/welfare/transactions', team.manager.token)).newItems).toEqual([]);
  });

  test('an item missing from the next collect of that month was cancelled and is removed', async () => {
    await collect([item('A1', '2026-06-03', 12_000), item('A2', '2026-06-04', 5_000)]);

    await collect([item('A2', '2026-06-04', 5_000)]);

    const result = await transactions();
    expect(ids(result.items)).toEqual(['2026-06-04:A2']);
    expect(ids(result.newItems)).toEqual(['2026-06-04:A2']);
    expect((await summary()).usedAmount).toBe(5_000);
  });

  test('a partial cancellation updates the amount without making the item new again', async () => {
    await collect([item('A1', '2026-06-03', 12_000, '가게', '음식점')]);
    await call(team.ctx, 'POST', '/welfare/transactions/ack', { token: team.member.token });

    await collect([item('A1', '2026-06-03', 7_000, '가게 (부분취소)', null)]);

    const result = await transactions();
    expect(result.newItems).toEqual([]);
    expect(result.items).toEqual([
      // PC가 업종을 다시 조회하지 않아 null로 와도 알고 있던 업종은 남는다.
      { id: '2026-06-03:A1', date: '2026-06-03', merchant: '가게 (부분취소)', amount: 7_000, category: '음식점' },
    ]);
  });

  test('replacing one month leaves other months alone', async () => {
    insertOld('M1', '2026-05-20', 9_000);

    await collect([item('A1', '2026-06-03', 12_000)]);

    expect(ids((await transactions('?from=2026-05-01')).items)).toEqual(['2026-06-03:A1', '2026-05-20:M1']);
  });

  test('a failed collect keeps what was stored and records nothing new', async () => {
    await collect([item('A1', '2026-06-03', 12_000)]);
    const before = await transactions();
    team.ctx.clock.advance(DAY / 24);

    dataOf(await reportFailure(team.ctx, team.member.token, 'SITE_ERROR', 'timeout'));

    const after = await transactions();
    expect(after.items).toEqual(before.items);
    expect(after.collectedAt).toBe(before.collectedAt);
    expect(
      team.ctx.db.prepare('SELECT last_error FROM welfare_collect_state WHERE user_id = ?').get(team.member.user.id),
    ).toEqual({ last_error: 'SITE_ERROR' });
  });
});

describe('GET /welfare/transactions', () => {
  beforeEach(async () => {
    insertOld('M1', '2026-05-20', 9_000);
    insertOld('M2', '2026-05-31', 1_000);
    insertOld('OLD', '2025-01-01', 700);
    await collect([item('A1', '2026-06-01', 3_000), item('A2', '2026-06-15', 4_000)]);
  });

  test('defaults to the first of this month through today, newest first, with the collect time', async () => {
    const result = await transactions();

    expect(result).toMatchObject({ from: '2026-06-01', to: '2026-06-15', total: 7_000 });
    expect(ids(result.items)).toEqual(['2026-06-15:A2', '2026-06-01:A1']);
    expect(result.collectedAt).toBe(new Date(team.ctx.clock.now()).toISOString());
  });

  test('a custom range is inclusive on both ends and may reach back to last January 1', async () => {
    expect(ids((await transactions('?from=2026-05-31&to=2026-06-01')).items)).toEqual([
      '2026-06-01:A1',
      '2026-05-31:M2',
    ]);
    const all = await transactions('?from=2025-01-01&to=2026-06-15');
    expect(all.total).toBe(17_700);
    expect(ids(all.items).at(-1)).toBe('2025-01-01:OLD');
  });

  test('new items are listed whatever the range', async () => {
    const result = await transactions('?from=2026-05-01&to=2026-05-31');

    expect(ids(result.items)).toEqual(['2026-05-31:M2', '2026-05-20:M1']);
    expect(ids(result.newItems)).toEqual(['2026-06-15:A2', '2026-06-01:A1']);
  });

  test('one user never sees another user\'s transactions', async () => {
    const managers = await get<WelfareTransactionsDto>(
      '/welfare/transactions?from=2025-01-01&to=2026-06-15',
      team.manager.token,
    );
    expect(managers.items).toEqual([]);
    expect(managers.newItems).toEqual([]);
  });
});

describe('GET /welfare/summary', () => {
  test('current month: default credit, entered balance, usage, days left and daily budget', async () => {
    await setPrevBalance(team.ctx, team.manager.token, team.member.user.id, 50_000);
    await collect([item('A1', '2026-06-03', 100_000), item('A2', '2026-06-10', 20_500)]);

    expect(await summary()).toEqual({
      month: '2026-06',
      from: '2026-06-01',
      to: '2026-06-15',
      prevBalance: 50_000,
      monthlyCredit: 300_000,
      availableAmount: 350_000,
      usedAmount: 120_500,
      usedPercent: 34,
      remainingAmount: 229_500,
      daysLeft: 16,
      dailyBudget: 14_343,
    });
  });

  test('next month the balance rolls over: previous + credit - used', async () => {
    await setPrevBalance(team.ctx, team.manager.token, team.member.user.id, 50_000);
    await collect([item('A1', '2026-06-03', 100_000)]);

    team.ctx.clock.advance(20 * DAY);

    expect(await summary()).toMatchObject({
      month: '2026-07',
      from: '2026-07-01',
      to: '2026-07-05',
      prevBalance: 250_000,
      availableAmount: 550_000,
      usedAmount: 0,
      remainingAmount: 550_000,
      daysLeft: 27,
    });
  });

  test('a credit change applies from this month on and does not rewrite earlier months', async () => {
    await setPrevBalance(team.ctx, team.manager.token, team.member.user.id, 0);
    team.ctx.clock.advance(20 * DAY);

    dataOf(
      await call(team.ctx, 'PUT', '/welfare/admin/credit', { token: team.manager.token, body: { monthlyCredit: 500_000 } }),
    );

    // 6월은 30만원, 7월부터 50만원
    expect(await summary()).toMatchObject({ prevBalance: 300_000, monthlyCredit: 500_000, availableAmount: 800_000 });
  });

  test('re-entering the balance re-anchors at the current month', async () => {
    await setPrevBalance(team.ctx, team.manager.token, team.member.user.id, 50_000);
    team.ctx.clock.advance(20 * DAY);
    expect((await summary()).prevBalance).toBe(350_000);

    await setPrevBalance(team.ctx, team.manager.token, team.member.user.id, 10_000);

    expect(await summary()).toMatchObject({ month: '2026-07', prevBalance: 10_000, availableAmount: 310_000 });
  });

  test('a negative entered balance (overspent last month) lowers what is available', async () => {
    await setPrevBalance(team.ctx, team.manager.token, team.member.user.id, -12_300);
    await collect([item('A1', '2026-06-03', 100_000)]);

    expect(await summary()).toMatchObject({
      prevBalance: -12_300,
      monthlyCredit: 300_000,
      availableAmount: 287_700,
      usedAmount: 100_000,
      usedPercent: 35,
      remainingAmount: 187_700,
      dailyBudget: 11_731,
    });

    team.ctx.clock.advance(20 * DAY);
    // 다음 달로 굴릴 때도 음수에서 시작한다: -12,300 + 300,000 - 100,000
    expect((await summary()).prevBalance).toBe(187_700);
  });

  test('a balance more negative than the credit leaves nothing available and 0% used', async () => {
    await setPrevBalance(team.ctx, team.manager.token, team.member.user.id, -400_000);

    expect(await summary()).toMatchObject({
      prevBalance: -400_000,
      availableAmount: -100_000,
      usedAmount: 0,
      usedPercent: 0,
      remainingAmount: -100_000,
      dailyBudget: -6_250,
    });
  });

  test('overspending shows a negative remaining amount and budget', async () => {
    await collect([item('A1', '2026-06-03', 316_000)]);

    expect(await summary()).toMatchObject({ remainingAmount: -16_000, usedPercent: 105, dailyBudget: -1_000 });
  });
});

describe('GET /welfare/calendar', () => {
  test('lists only the days with usage, in date order, with paging flags', async () => {
    await collect([
      item('A1', '2026-06-03', 3_000),
      item('A2', '2026-06-03', 2_000),
      item('A3', '2026-06-10', 7_000),
    ]);

    const calendar = await get<WelfareCalendarDto>('/welfare/calendar?month=2026-06');

    expect(calendar).toMatchObject({ month: '2026-06', total: 12_000, hasPrev: true, hasNext: false });
    expect(calendar.days.map((d) => [d.date, d.total, d.items.length])).toEqual([
      ['2026-06-03', 5_000, 2],
      ['2026-06-10', 7_000, 1],
    ]);
    expect(calendar.days[0]?.items[0]).toMatchObject({ date: '2026-06-03', amount: expect.any(Number) });
  });

  test('an empty month is an empty calendar; the first allowed month has no previous', async () => {
    expect(await get<WelfareCalendarDto>('/welfare/calendar?month=2025-01')).toEqual({
      month: '2025-01',
      total: 0,
      days: [],
      hasPrev: false,
      hasNext: true,
    });
  });
});

describe('welfare alarms', () => {
  const put = (body: object, token = team.member.token) =>
    call<WelfareAlarmsDto>(team.ctx, 'PUT', '/welfare/alarms', { token, body });

  test('everything is off until the user turns it on', async () => {
    expect(await get<WelfareAlarmsDto>('/welfare/alarms')).toEqual({ briefing: false, newItems: false, capture: false });
    expect(countRows(team.ctx, 'welfare_alarms')).toBe(0);
  });

  test('updates are stored per user and can be changed again', async () => {
    expect(dataOf(await put({ briefing: true, newItems: false, capture: true }))).toEqual({
      briefing: true,
      newItems: false,
      capture: true,
    });
    expect(dataOf(await put({ briefing: false, newItems: true, capture: true }))).toEqual({
      briefing: false,
      newItems: true,
      capture: true,
    });
    expect(await get<WelfareAlarmsDto>('/welfare/alarms', team.manager.token)).toEqual({
      briefing: false,
      newItems: false,
      capture: false,
    });
    expect(errorCodeOf(await put({ briefing: true }))).toBe('VALIDATION');
  });
});
