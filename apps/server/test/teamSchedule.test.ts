import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { TEAM_SPACE_LIMITS, type ScheduleEntryDto, type ScheduleMonthDto } from '@deeri/shared';
import { call, dataOf, errorCodeOf } from './helpers/testApp.js';
import {
  addEntry,
  addEntryOk,
  createSpaceTeam,
  entryBody,
  month,
  nowIso,
  overview,
  tick,
  type SpaceTeam,
} from './helpers/teamSpace.js';

let team: SpaceTeam;

beforeEach(async () => {
  team = await createSpaceTeam();
});
afterEach(async () => {
  await team.ctx.app.close();
});

const updateEntry = (token: string, id: string, overrides: Record<string, unknown> = {}) =>
  call<ScheduleEntryDto>(team.ctx, 'PUT', `/schedule/${id}`, { token, body: entryBody(overrides) });
const deleteEntry = (token: string, id: string) => call(team.ctx, 'DELETE', `/schedule/${id}`, { token });
const markSeen = (token: string) => call(team.ctx, 'POST', '/schedule/seen', { token });
const joinedAtIso = (userId: string): string =>
  new Date(Number(team.ctx.db.prepare('SELECT joined_at FROM users WHERE id = ?').get(userId)?.['joined_at'])).toISOString();

describe('team schedule: access and validation', () => {
  test('every route needs a login and a team', async () => {
    const routes: [method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, body?: unknown][] = [
      ['GET', '/schedule?month=2026-02'],
      ['POST', '/schedule', entryBody()],
      ['PUT', '/schedule/x', entryBody()],
      ['DELETE', '/schedule/x'],
      ['POST', '/schedule/seen'],
    ];
    for (const [method, url, body] of routes) {
      const withBody = body === undefined ? {} : { body };
      expect([url, (await call(team.ctx, method, url, withBody)).status]).toEqual([url, 401]);
      expect([url, errorCodeOf(await call(team.ctx, method, url, { token: team.loner.token, ...withBody }))]).toEqual([
        url,
        'NOT_IN_TEAM',
      ]);
    }
  });

  test('dates, times, spans and titles are checked', async () => {
    const L = TEAM_SPACE_LIMITS;
    const bad = [
      entryBody({ title: '' }),
      entryBody({ title: 'a'.repeat(L.scheduleTitleMax + 1) }),
      entryBody({ title: '줄\n바꿈' }),
      entryBody({ startDate: '2026-02-30' }),
      entryBody({ startDate: '2026/02/10' }),
      entryBody({ endDate: '2026-02-09' }),
      entryBody({ startDate: '2026-01-01', endDate: '2026-02-01' }),
      entryBody({ allDay: false }),
      entryBody({ allDay: false, startTime: '09:00' }),
      entryBody({ allDay: false, startTime: '09:00', endTime: '09:00' }),
      entryBody({ allDay: false, startTime: '25:00', endTime: '26:00' }),
    ];
    for (const body of bad) {
      expect([body, errorCodeOf(await addEntry(team, team.member.token, body))]).toEqual([body, 'VALIDATION']);
    }
    for (const value of ['2026-13', '2026-2', '']) {
      const res = await call(team.ctx, 'GET', `/schedule?month=${value}`, { token: team.member.token });
      expect([value, errorCodeOf(res)]).toEqual([value, 'VALIDATION']);
    }
    expect(errorCodeOf(await call(team.ctx, 'GET', '/schedule', { token: team.member.token }))).toBe('VALIDATION');

    // 31일까지는 된다. 여러 날 일정은 끝 시간이 시작 시간보다 일러도 된다.
    expect((await addEntry(team, team.member.token, { startDate: '2026-01-01', endDate: '2026-01-31' })).status).toBe(200);
    const overnight = await addEntry(team, team.member.token, {
      startDate: '2026-02-10',
      endDate: '2026-02-11',
      allDay: false,
      startTime: '22:00',
      endTime: '06:00',
    });
    expect(overnight.status).toBe(200);
  });
});

describe('team schedule: entries', () => {
  test('a one-day entry stores endDate = startDate; all-day entries drop their times', async () => {
    const createdAt = nowIso(team);
    const entry = await addEntryOk(team, team.member.token, {
      title: '  병원  ',
      startTime: '09:00',
      endTime: '10:00',
    });

    expect(entry).toEqual({
      id: expect.any(String),
      userId: team.member.user.id,
      nickname: 'member_1',
      name: team.member.user.name,
      character: team.member.user.character,
      title: '병원',
      startDate: '2026-02-10',
      endDate: '2026-02-10',
      allDay: true,
      startTime: null,
      endTime: null,
      createdAt,
      mine: true,
    });
    const timed = await addEntryOk(team, team.member.token, { allDay: false, startTime: '14:00', endTime: '15:30' });
    expect([timed.allDay, timed.startTime, timed.endTime]).toEqual([false, '14:00', '15:30']);
  });

  test('a month shows every entry that touches it, ordered by day, all-day first, time, then creation', async () => {
    const add = (title: string, overrides: Record<string, unknown>) =>
      addEntryOk(team, team.member.token, { title, ...overrides });
    await add('1월', { startDate: '2026-01-05' });
    await add('걸친 1-2월', { startDate: '2026-01-30', endDate: '2026-02-02' });
    await add('오후', { startDate: '2026-02-10', allDay: false, startTime: '14:00', endTime: '15:00' });
    await add('오전', { startDate: '2026-02-10', allDay: false, startTime: '09:00', endTime: '10:00' });
    await add('종일1', { startDate: '2026-02-10' });
    await addEntryOk(team, team.admin.token, { title: '종일2', startDate: '2026-02-10' });
    await add('걸친 2-3월', { startDate: '2026-02-28', endDate: '2026-03-01' });
    await add('3월', { startDate: '2026-03-05' });
    await add('1-3월 내내', { startDate: '2026-01-20', endDate: '2026-02-19' });

    const feb = await month(team, team.third.token, '2026-02');
    const mar = await month(team, team.third.token, '2026-03');
    const apr = await month(team, team.third.token, '2026-04');

    expect(feb.month).toBe('2026-02');
    expect(feb.entries.map((e) => e.title)).toEqual([
      '1-3월 내내',
      '걸친 1-2월',
      '종일1',
      '종일2',
      '오전',
      '오후',
      '걸친 2-3월',
    ]);
    expect(feb.entries.map((e) => e.mine)).toEqual([false, false, false, false, false, false, false]);
    expect(mar.entries.map((e) => e.title)).toEqual(['걸친 2-3월', '3월']);
    expect(apr.entries).toEqual([]);
    expect((await month(team, team.member.token, '2026-02')).entries.filter((e) => e.mine)).toHaveLength(6);
  });

  test('only the owner can change or delete an entry; others get SCHEDULE_NOT_FOUND', async () => {
    const entry = await addEntryOk(team, team.member.token);
    const outsiders = [team.admin.token, team.third.token, team.outsider.token];

    for (const token of outsiders) {
      expect(errorCodeOf(await updateEntry(token, entry.id, { title: '남의 것' }))).toBe('SCHEDULE_NOT_FOUND');
      expect(errorCodeOf(await deleteEntry(token, entry.id))).toBe('SCHEDULE_NOT_FOUND');
    }
    expect(errorCodeOf(await updateEntry(team.member.token, 'nope'))).toBe('SCHEDULE_NOT_FOUND');
    expect(errorCodeOf(await updateEntry(team.member.token, entry.id, { endDate: '2026-01-01' }))).toBe('VALIDATION');

    const updated = dataOf(
      await updateEntry(team.member.token, entry.id, {
        title: '외근',
        startDate: '2026-02-11',
        endDate: '2026-02-12',
        allDay: false,
        startTime: '10:00',
        endTime: '11:00',
      }),
    );
    expect(updated).toMatchObject({
      id: entry.id,
      title: '외근',
      startDate: '2026-02-11',
      endDate: '2026-02-12',
      allDay: false,
      startTime: '10:00',
      endTime: '11:00',
      createdAt: entry.createdAt,
      mine: true,
    });
    // 다른 팀의 달 보기에는 보이지 않는다.
    expect((await month(team, team.outsider.token, '2026-02')).entries).toEqual([]);

    expect(dataOf(await deleteEntry(team.member.token, entry.id))).toEqual({ ok: true });
    expect((await month(team, team.admin.token, '2026-02')).entries).toEqual([]);
    expect(errorCodeOf(await deleteEntry(team.member.token, entry.id))).toBe('SCHEDULE_NOT_FOUND');
  });

  test('one person can start at most schedulesPerMonthMax entries in a month', async () => {
    const max = TEAM_SPACE_LIMITS.schedulesPerMonthMax;
    const insert = team.ctx.db.prepare(
      `INSERT INTO schedule_entries (id, team_id, user_id, title, start_date, end_date, all_day, created_at)
       VALUES (?, ?, ?, '채움', '2026-02-01', '2026-02-01', 1, ?)`,
    );
    for (let i = 0; i < max - 1; i += 1) {
      insert.run(`fill-${i}`, team.teamId, team.member.user.id, team.ctx.clock.now());
    }
    const last = await addEntryOk(team, team.member.token, { startDate: '2026-02-28' });

    const over = await addEntry(team, team.member.token, { startDate: '2026-02-15' });
    expect(errorCodeOf(over)).toBe('VALIDATION');
    expect(over.body.success ? '' : over.body.error.message).toContain(String(max));
    // 다른 달, 다른 사람은 상관없다. 이전 달에 시작해 이 달에 걸친 일정도 이 달 수에 들지 않는다.
    const march = await addEntryOk(team, team.member.token, { startDate: '2026-03-01' });
    expect((await addEntry(team, team.third.token, { startDate: '2026-02-15' })).status).toBe(200);
    expect((await addEntry(team, team.member.token, { startDate: '2026-01-31', endDate: '2026-02-03' })).status).toBe(200);
    // 고치기: 같은 달 안에서는 되고, 꽉 찬 달로 옮기는 것은 안 된다.
    expect((await updateEntry(team.member.token, last.id, { startDate: '2026-02-27' })).status).toBe(200);
    expect(errorCodeOf(await updateEntry(team.member.token, march.id, { startDate: '2026-02-20' }))).toBe('VALIDATION');
  });
});

describe('team schedule: seen marks', () => {
  test("seenAt starts at my join time; entries by others after it are new until I say I've seen them", async () => {
    const before: ScheduleMonthDto = await month(team, team.member.token, '2026-02');
    expect(before.seenAt).toBe(joinedAtIso(team.member.user.id));
    expect((await overview(team, team.member.token)).schedule.newEntries).toBe(0);

    await addEntryOk(team, team.admin.token);
    await addEntryOk(team, team.member.token);
    await addEntryOk(team, team.outsider.token);

    expect((await overview(team, team.member.token)).schedule.newEntries).toBe(1);
    expect((await overview(team, team.third.token)).schedule.newEntries).toBe(2);
    expect((await overview(team, team.admin.token)).schedule.newEntries).toBe(1);
    expect((await overview(team, team.outsider.token)).schedule.newEntries).toBe(0);

    tick(team);
    const seenAt = nowIso(team);
    expect(dataOf(await markSeen(team.member.token))).toEqual({ ok: true });

    expect((await month(team, team.member.token, '2026-02')).seenAt).toBe(seenAt);
    expect((await overview(team, team.member.token)).schedule.newEntries).toBe(0);
    expect((await overview(team, team.third.token)).schedule.newEntries).toBe(2);

    tick(team);
    await addEntryOk(team, team.third.token, { startDate: '2027-05-01' });
    expect((await overview(team, team.member.token)).schedule.newEntries).toBe(1);
    // 다시 봤다고 알리면 기준이 새로 잡힌다.
    dataOf(await markSeen(team.member.token));
    expect((await overview(team, team.member.token)).schedule.newEntries).toBe(0);
  });

  test('editing an entry does not make it new again', async () => {
    const entry = await addEntryOk(team, team.admin.token);
    dataOf(await markSeen(team.member.token));
    tick(team);
    dataOf(await updateEntry(team.admin.token, entry.id, { title: '고침' }));
    expect((await overview(team, team.member.token)).schedule.newEntries).toBe(0);
  });
});
