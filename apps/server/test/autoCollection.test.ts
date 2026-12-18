import { afterEach, describe, expect, test } from 'vitest';
import type { AssetTeamDto, AutoCollectionDto, CollectionListDto } from '@deeri/shared';
import { deadlineAt, nextSendAt } from '../src/features/collections/autoSchedule.js';
import { createAssetTeam } from './helpers/assets.js';
import { call, dataOf, errorCodeOf, signupAndJoin, type TestContext } from './helpers/testApp.js';
import { createWeeklyTeam, goTo, THIS_WEEK } from './helpers/weeklyReport.js';
import { createWelfareTeam, DAY, flush, HOUR, kst, uploadCapture } from './helpers/welfare.js';

const iso = (at: number): string => new Date(at).toISOString();
/** 2026년 6월 15일은 월요일이다. */
const MONDAY = kst(2026, 6, 15, 9);

const settings = (overrides: object = {}) => ({
  enabled: true,
  cycle: 'weekly',
  weekday: 5,
  monthDay: 1,
  date: null,
  time: '10:00',
  deadlineDays: 0,
  deadlineTime: '17:00',
  userIds: null,
  ...overrides,
});

let ctx: TestContext | null = null;
afterEach(async () => {
  await ctx?.app.close();
  ctx = null;
});
const app = (): TestContext => {
  if (!ctx) throw new Error('no test app');
  return ctx;
};

const runDue = (): void => app().autoCollections.forEach((auto) => auto.runDue());
const read = (feature: string, token: string) => call<AutoCollectionDto>(app(), 'GET', `/${feature}/admin/auto-collection`, { token });
const save = (feature: string, token: string, overrides: object = {}) =>
  call<AutoCollectionDto>(app(), 'PUT', `/${feature}/admin/auto-collection`, { token, body: settings(overrides) });
const listOf = async (feature: string, token: string) =>
  dataOf(await call<CollectionListDto>(app(), 'GET', `/${feature}/admin/collections`, { token })).collections;

describe('when to send', () => {
  const rule = (overrides: object = {}) => ({ cycle: 'weekly' as const, weekday: 5, monthDay: 1, date: null, time: '10:00', ...overrides });

  test('weekly: the next such weekday, today only while the time has not passed', () => {
    expect(nextSendAt(rule(), MONDAY)).toBe(kst(2026, 6, 19, 10));
    expect(nextSendAt(rule({ weekday: 1 }), MONDAY)).toBe(kst(2026, 6, 15, 10));
    expect(nextSendAt(rule({ weekday: 1 }), kst(2026, 6, 15, 10))).toBe(kst(2026, 6, 22, 10));
    expect(nextSendAt(rule({ weekday: 0 }), MONDAY)).toBe(kst(2026, 6, 21, 10));
  });

  test('monthly: that day of this month, or of the next once it has passed', () => {
    const monthly = rule({ cycle: 'monthly', monthDay: 28 });
    expect(nextSendAt(monthly, MONDAY)).toBe(kst(2026, 6, 28, 10));
    expect(nextSendAt(monthly, kst(2026, 6, 28, 10))).toBe(kst(2026, 7, 28, 10));
    expect(nextSendAt(rule({ cycle: 'monthly', monthDay: 1 }), kst(2026, 12, 15))).toBe(kst(2027, 1, 1, 10));
  });

  test('once: only while that day is ahead', () => {
    expect(nextSendAt(rule({ cycle: 'once', date: '2026-06-20' }), MONDAY)).toBe(kst(2026, 6, 20, 10));
    expect(nextSendAt(rule({ cycle: 'once', date: '2026-06-15', time: '09:00' }), MONDAY)).toBeNull();
    expect(nextSendAt(rule({ cycle: 'once' }), MONDAY)).toBeNull();
  });

  test('the deadline counts days from the day it was sent', () => {
    expect(deadlineAt({ deadlineDays: 0, deadlineTime: '17:00' }, kst(2026, 6, 19, 10))).toBe(kst(2026, 6, 19, 17));
    expect(deadlineAt({ deadlineDays: 3, deadlineTime: '09:30' }, kst(2026, 6, 29, 23, 59))).toBe(kst(2026, 7, 2, 9, 30));
  });
});

describe('assets', () => {
  test('it is off until saved, and only the manager reads or changes it', async () => {
    const team = await createAssetTeam(MONDAY);
    ctx = team.ctx;
    const initial = dataOf(await read('assets', team.manager.token));
    expect(initial).toMatchObject({ enabled: false, nextAt: null, userIds: null });
    expect(initial.people.map(({ nickname }) => nickname)).toEqual(['manager_1', 'member_1']);
    expect(errorCodeOf(await read('assets', team.member.token))).toBe('FORBIDDEN');
    expect(errorCodeOf(await save('assets', team.member.token))).toBe('FORBIDDEN');
  });

  test('while it is on nobody requests by hand; it sends at the time and moves on a week', async () => {
    const team = await createAssetTeam(MONDAY);
    ctx = team.ctx;
    const friday = kst(2026, 6, 19, 10);
    expect(dataOf(await save('assets', team.manager.token)).nextAt).toBe(iso(friday));
    const byHand = await call<AssetTeamDto>(ctx, 'POST', '/assets/admin/collections', { token: team.manager.token, body: {} });
    expect(errorCodeOf(byHand)).toBe('VALIDATION');
    expect(errorCodeOf(await call(ctx, 'POST', '/assets/admin/collection', { token: team.manager.token }))).toBe('VALIDATION');

    runDue();
    expect(await listOf('assets', team.manager.token)).toEqual([]);

    goTo(ctx, friday + 5_000);
    runDue();
    runDue();
    await flush();
    const collections = await listOf('assets', team.manager.token);
    expect(collections).toHaveLength(1);
    expect(collections[0]).toMatchObject({ state: 'active', total: 2, deadline: iso(kst(2026, 6, 19, 17)) });
    expect(ctx.sender.notifications).toHaveLength(2);
    expect(dataOf(await read('assets', team.manager.token)).nextAt).toBe(iso(kst(2026, 6, 26, 10)));
  });

  test('a time missed by more than an hour (the server was down) is skipped, not sent late', async () => {
    const team = await createAssetTeam(MONDAY);
    ctx = team.ctx;
    await save('assets', team.manager.token);
    goTo(ctx, kst(2026, 6, 19, 18));
    runDue();
    await flush();
    expect(await listOf('assets', team.manager.token)).toEqual([]);
    expect(dataOf(await read('assets', team.manager.token)).nextAt).toBe(iso(kst(2026, 6, 26, 10)));
  });

  test('saving other fields just before it sends keeps that time; changing the time moves it', async () => {
    const team = await createAssetTeam(MONDAY);
    ctx = team.ctx;
    const friday = kst(2026, 6, 19, 10);
    await save('assets', team.manager.token);
    goTo(ctx, friday + 5_000);
    expect(dataOf(await save('assets', team.manager.token, { deadlineTime: '18:00' })).nextAt).toBe(iso(friday));
    runDue();
    await flush();
    const [collection] = await listOf('assets', team.manager.token);
    expect(collection).toMatchObject({ deadline: iso(kst(2026, 6, 19, 18)) });
    expect(dataOf(await save('assets', team.manager.token, { time: '11:00' })).nextAt).toBe(iso(kst(2026, 6, 19, 11)));
  });

  test('only the chosen people who are still in the team are asked', async () => {
    const team = await createAssetTeam(MONDAY);
    ctx = team.ctx;
    dataOf(await save('assets', team.manager.token, { userIds: [team.member.user.id, 'gone'], deadlineDays: 2 }));
    goTo(ctx, kst(2026, 6, 19, 10));
    runDue();
    const [collection] = await listOf('assets', team.manager.token);
    expect(collection).toMatchObject({ total: 1, deadline: iso(kst(2026, 6, 21, 17)) });
  });

  test('everyone includes a person who joined after it was saved', async () => {
    const team = await createAssetTeam(MONDAY);
    ctx = team.ctx;
    dataOf(await save('assets', team.manager.token));
    await signupAndJoin(ctx, 'U0000CCCC', 'member_2', team.code, team.manager.token);
    goTo(ctx, kst(2026, 6, 19, 10));
    runDue();
    expect((await listOf('assets', team.manager.token))[0]).toMatchObject({ total: 3 });
  });

  test('a single day sends once and turns itself off', async () => {
    const team = await createAssetTeam(MONDAY);
    ctx = team.ctx;
    expect(errorCodeOf(await save('assets', team.manager.token, { cycle: 'once', date: '2026-06-14' }))).toBe('VALIDATION');
    expect(errorCodeOf(await save('assets', team.manager.token, { cycle: 'once' }))).toBe('VALIDATION');
    dataOf(await save('assets', team.manager.token, { cycle: 'once', date: '2026-06-16' }));
    goTo(ctx, kst(2026, 6, 16, 10));
    runDue();
    expect(await listOf('assets', team.manager.token)).toHaveLength(1);
    expect(dataOf(await read('assets', team.manager.token))).toMatchObject({ enabled: false, nextAt: null });
    const byHand = await call<AssetTeamDto>(ctx, 'POST', '/assets/admin/collections', {
      token: team.manager.token,
      body: { replaces: (await listOf('assets', team.manager.token))[0]?.id },
    });
    expect(byHand.status).toBe(200);
  });

  test('turning it off stops it; a deadline before the sending time is refused', async () => {
    const team = await createAssetTeam(MONDAY);
    ctx = team.ctx;
    expect(errorCodeOf(await save('assets', team.manager.token, { deadlineTime: '10:00' }))).toBe('VALIDATION');
    expect(errorCodeOf(await save('assets', team.manager.token, { deadlineDays: 4 }))).toBe('VALIDATION');
    expect(errorCodeOf(await save('assets', team.manager.token, { monthDay: 29 }))).toBe('VALIDATION');
    dataOf(await save('assets', team.manager.token));
    expect(dataOf(await save('assets', team.manager.token, { enabled: false }))).toMatchObject({ enabled: false, nextAt: null });
    goTo(ctx, kst(2026, 6, 19, 10));
    runDue();
    expect(await listOf('assets', team.manager.token)).toEqual([]);
  });

  test('an open collection is joined, and the signatures it has stay', async () => {
    const team = await createAssetTeam(MONDAY);
    ctx = team.ctx;
    const first = dataOf(
      await call<AssetTeamDto>(ctx, 'POST', '/assets/admin/collections', {
        token: team.manager.token,
        body: { deadline: iso(MONDAY + 10 * DAY) },
      }),
    ).collection;
    dataOf(await save('assets', team.manager.token, { deadlineDays: 1 }));
    goTo(ctx, kst(2026, 6, 19, 10));
    runDue();
    const collections = await listOf('assets', team.manager.token);
    expect(collections).toHaveLength(1);
    expect(collections[0]).toMatchObject({ id: first?.id, deadline: iso(kst(2026, 6, 20, 17)) });
  });
});

describe('weekly report', () => {
  test('it asks for the week it is sent in', async () => {
    const team = await createWeeklyTeam();
    ctx = team.ctx;
    // 12월 16일(수)에 켠다: 금요일 10시에 보낸다.
    dataOf(await save('weekly-report', team.manager.token));
    const byHand = await call(ctx, 'POST', '/weekly-report/admin/collections', { token: team.manager.token, body: {} });
    expect(errorCodeOf(byHand)).toBe('VALIDATION');
    goTo(ctx, kst(2026, 12, 18, 10));
    runDue();
    const [collection] = await listOf('weekly-report', team.manager.token);
    expect(collection).toMatchObject({ scope: THIS_WEEK, total: 2, deadline: iso(kst(2026, 12, 18, 17)) });
  });
});

describe('welfare', () => {
  test('nobody has a capture: that month is skipped and it moves on', async () => {
    const team = await createWelfareTeam(kst(2026, 7, 20, 9));
    ctx = team.ctx;
    dataOf(await save('welfare', team.manager.token, { cycle: 'monthly', monthDay: 5, deadlineDays: 3 }));
    goTo(ctx, kst(2026, 8, 5, 10));
    runDue();
    expect(await listOf('welfare', team.manager.token)).toEqual([]);
    const { people, nextAt } = dataOf(await read('welfare', team.manager.token));
    expect(people.map(({ noCapture }) => noCapture)).toEqual([true, true]);
    expect(nextAt).toBe(iso(kst(2026, 9, 5, 10)));
  });

  test('it asks for last month, and only the people who have a capture then', async () => {
    const team = await createWelfareTeam(kst(2026, 7, 28, 9));
    ctx = team.ctx;
    dataOf(await save('welfare', team.manager.token, { cycle: 'monthly', monthDay: 5, deadlineDays: 3 }));
    goTo(ctx, kst(2026, 8, 1, 9));
    dataOf(await uploadCapture(ctx, team.member.token, '2026-07'));
    const byHand = await call(ctx, 'POST', '/welfare/admin/collections', { token: team.manager.token, body: { month: '2026-07' } });
    expect(errorCodeOf(byHand)).toBe('VALIDATION');

    goTo(ctx, kst(2026, 8, 5, 10) + HOUR);
    runDue();
    const [collection] = await listOf('welfare', team.manager.token);
    expect(collection).toMatchObject({ scope: '2026-07', total: 1, deadline: iso(kst(2026, 8, 8, 17)) });
    expect(dataOf(await read('welfare', team.manager.token)).people.map(({ noCapture }) => noCapture)).toEqual([true, false]);
  });
});
