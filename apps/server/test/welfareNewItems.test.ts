import { afterEach, describe, expect, test } from 'vitest';
import type { WelfareOverviewDto, WelfareTransactionsDto } from '@deeri/shared';
import { startOfDay } from '../src/features/welfare/dates.js';
import { call, dataOf, item, teamInvariantViolations } from './helpers/testApp.js';
import { createWelfareTeam, HOUR, kst, upload, type WelfareTeam } from './helpers/welfare.js';

const MINUTE = 60 * 1000;

let team: WelfareTeam | undefined;
afterEach(async () => {
  if (!team) return;
  expect(teamInvariantViolations(team.ctx.db)).toEqual([]);
  await team.ctx.app.close();
  team = undefined;
});
const current = (): WelfareTeam => {
  if (!team) throw new Error('team not created');
  return team;
};

const transactions = async () =>
  dataOf(await call<WelfareTransactionsDto>(current().ctx, 'GET', '/welfare/transactions', { token: current().member.token }));
const badge = async () =>
  dataOf(await call<WelfareOverviewDto>(current().ctx, 'GET', '/welfare/overview', { token: current().member.token })).badges
    .transactions;
const ids = (items: { id: string }[]) => items.map((entry) => entry.id);
const collect = async (items: ReturnType<typeof item>[]) => dataOf(await upload(current().ctx, current().member.token, items));
/** 시계를 그 KST 시각으로 옮긴다. */
const moveTo = (epochMs: number) => current().ctx.clock.advance(epochMs - current().ctx.clock.now());

describe('startOfDay', () => {
  test('is midnight KST of the day the instant falls on', () => {
    expect(startOfDay(kst(2026, 6, 15, 0, 0))).toBe(kst(2026, 6, 15, 0, 0));
    expect(startOfDay(kst(2026, 6, 15, 23, 59))).toBe(kst(2026, 6, 15, 0, 0));
    expect(startOfDay(kst(2026, 6, 15, 8, 59))).toBe(kst(2026, 6, 15, 0, 0));
    expect(startOfDay(kst(2026, 1, 1, 0, 0) - 1)).toBe(kst(2025, 12, 31, 0, 0));
  });
});

describe('new transactions stop being new when the KST date changes', () => {
  test('an item first seen at 23:59 is new until midnight, then only in the normal list', async () => {
    team = await createWelfareTeam(kst(2026, 6, 14, 20, 0));
    moveTo(kst(2026, 6, 14, 23, 59));
    await collect([item('A1', '2026-06-03', 12_000)]);
    expect(ids((await transactions()).newItems)).toEqual(['2026-06-03:A1']);
    expect(await badge()).toBe(true);

    moveTo(kst(2026, 6, 15, 0, 0));

    const after = await transactions();
    expect(after.newItems).toEqual([]);
    expect(ids(after.items)).toEqual(['2026-06-03:A1']);
    expect(await badge()).toBe(false);
  });

  test('an item first seen at 00:00 is new for that whole day', async () => {
    team = await createWelfareTeam(kst(2026, 6, 14, 20, 0));
    moveTo(kst(2026, 6, 15, 0, 0));
    await collect([item('A1', '2026-06-03', 12_000)]);

    moveTo(kst(2026, 6, 15, 23, 59));
    expect(ids((await transactions()).newItems)).toEqual(['2026-06-03:A1']);
    expect(await badge()).toBe(true);

    moveTo(kst(2026, 6, 16, 0, 0));
    expect((await transactions()).newItems).toEqual([]);
    expect(await badge()).toBe(false);
  });

  test('only items first seen today are new when unconfirmed ones from yesterday remain', async () => {
    team = await createWelfareTeam(kst(2026, 6, 14, 10, 0));
    await collect([item('A1', '2026-06-03', 12_000)]);
    moveTo(kst(2026, 6, 15, 9, 0));
    await collect([item('A1', '2026-06-03', 12_000), item('A2', '2026-06-10', 5_000)]);

    const result = await transactions();

    expect(ids(result.newItems)).toEqual(['2026-06-10:A2']);
    expect(ids(result.items)).toEqual(['2026-06-10:A2', '2026-06-03:A1']);
    expect(await badge()).toBe(true);
  });

  test('collecting yesterday\'s item again does not make it new again', async () => {
    team = await createWelfareTeam(kst(2026, 6, 14, 10, 0));
    await collect([item('A1', '2026-06-03', 12_000)]);
    moveTo(kst(2026, 6, 15, 0, 0) + MINUTE);

    await collect([item('A1', '2026-06-03', 15_000)]);

    expect((await transactions()).newItems).toEqual([]);
    expect(await badge()).toBe(false);
  });

  test('confirming still clears everything, including unconfirmed rows from earlier days', async () => {
    team = await createWelfareTeam(kst(2026, 6, 14, 10, 0));
    await collect([item('A1', '2026-06-03', 12_000)]);
    moveTo(kst(2026, 6, 15, 10, 0));
    await collect([item('A1', '2026-06-03', 12_000), item('A2', '2026-06-10', 5_000)]);

    dataOf(await call(current().ctx, 'POST', '/welfare/transactions/ack', { token: current().member.token }));
    current().ctx.clock.advance(HOUR);

    expect((await transactions()).newItems).toEqual([]);
    expect(
      current().ctx.db.prepare('SELECT COUNT(*) AS n FROM welfare_transactions WHERE acknowledged_at IS NULL').get()?.['n'],
    ).toBe(0);
  });
});
