import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { dataOf, errorCodeOf, signupAndJoin, teamInvariantViolations } from './helpers/testApp.js';
import { HOUR, kst } from './helpers/welfare.js';
import {
  addEntry,
  createWeeklyTeam,
  goTo,
  LAST_WEEK,
  mine,
  NEXT_WEEK,
  requestCollection,
  sign,
  teamView,
  THIS_WEEK,
  type WeeklyTeam,
} from './helpers/weeklyReport.js';
import { deadlineOf } from '../src/features/weekly-report/week.js';

/** 이번 주가 끝나는 순간: 일요일에서 월요일로 넘어가는 자정(KST) */
const MIDNIGHT = kst(2026, 12, 21, 0);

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
const join = () => signupAndJoin(team.ctx, 'U0000CCCC', 'late_1', team.code, mgr());
const nicknames = async (week?: string) => (await teamView(team.ctx, mgr(), week)).members.map((member) => member.nickname);

describe('turning into the next week', () => {
  test('Sunday night still belongs to this week; Monday 00:00 KST starts an empty new one', async () => {
    dataOf(await addEntry(team.ctx, mem()));

    goTo(team.ctx, MIDNIGHT - 1000);
    expect(await mine(team.ctx, mem())).toMatchObject({ week: { weekStart: THIS_WEEK }, editable: true, status: null });

    goTo(team.ctx, MIDNIGHT);
    expect(await mine(team.ctx, mem())).toMatchObject({
      week: { weekStart: NEXT_WEEK, isCurrent: true },
      entries: [],
      editable: true,
      status: null,
    });
    expect((await mine(team.ctx, mem(), THIS_WEEK)).entries).toHaveLength(1);
  });
});

describe('joining in the middle of a week', () => {
  test('the newcomer is in this week, but not in the weeks before', async () => {
    await join();
    expect(await nicknames()).toContain('late_1');
    expect(await nicknames(LAST_WEEK)).not.toContain('late_1');
  });

  test('a newcomer after the request is not waited for; the next request includes them', async () => {
    const first = dataOf(await requestCollection(team.ctx, mgr())).week.collection;
    const late = await join();
    expect((await mine(team.ctx, late.token)).status).toBeNull();
    expect((await teamView(team.ctx, mgr())).week.collection?.total).toBe(2);

    dataOf(await requestCollection(team.ctx, mgr(), { replaces: first?.id }));
    expect((await mine(team.ctx, late.token)).status).toBe('pending');
    expect((await teamView(team.ctx, mgr())).week.collection?.total).toBe(3);
  });

  test('someone who joins after the deadline can still write for that week', async () => {
    goTo(team.ctx, MIDNIGHT - 24 * HOUR);
    const late = await join();
    expect(dataOf(await addEntry(team.ctx, late.token))).toMatchObject({ editable: true, status: null });
  });
});

describe('deadlineOf', () => {
  const WEEK = '2026-12-21';
  const deadlineWith = (...holidays: string[]) => deadlineOf(WEEK, (date) => holidays.includes(date));

  test('moves a deadline that falls on a holiday to the last day before it that is not one', () => {
    expect(deadlineWith()).toBe(Date.parse('2026-12-25T17:00:00+09:00'));
    expect(deadlineWith('2026-12-25')).toBe(Date.parse('2026-12-24T17:00:00+09:00'));
    expect(deadlineWith('2026-12-24', '2026-12-25')).toBe(Date.parse('2026-12-23T17:00:00+09:00'));
  });

  test('stays where it was set when every day before it is a holiday too', () => {
    const all = ['21', '22', '23', '24', '25'].map((day) => `2026-12-${day}`);
    expect(deadlineWith(...all)).toBe(Date.parse('2026-12-25T17:00:00+09:00'));
  });
});
