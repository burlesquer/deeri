import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { ASANA_MEETING_LIMITS, type AsanaMeetingNewsDto, type SessionResult } from '@deeri/shared';
import { call, createTestApp, dataOf, errorCodeOf, signupPersonal, type TestContext } from './helpers/testApp.js';

let ctx: TestContext;
let me: SessionResult;
let other: SessionResult;
beforeEach(async () => {
  ctx = await createTestApp();
  me = await signupPersonal(ctx, 'U0000AAAA', 'member_1');
  other = await signupPersonal(ctx, 'U0000BBBB', 'member_2');
});
afterEach(async () => {
  await ctx.app.close();
});

const sync = (token: string, gids: unknown) =>
  call<AsanaMeetingNewsDto>(ctx, 'POST', '/asana/meetings/sync', { token, body: { gids } });
const unseen = async (token: string, gids: readonly string[]) => dataOf(await sync(token, gids)).unseen;
const seen = (token: string, gid: unknown) => call(ctx, 'POST', '/asana/meetings/seen', { token, body: { gid } });
const storedGids = (userId: string): string[] =>
  ctx.db
    .prepare('SELECT gid FROM asana_meeting_seen WHERE user_id = ? ORDER BY gid')
    .all(userId)
    .map((row) => String(row['gid']));

describe('asana meetings: what I have seen', () => {
  test('the first sync takes every meeting I already attend as seen', async () => {
    expect(await unseen(me.token, ['11', '12'])).toEqual([]);
    expect(await unseen(me.token, ['11', '12'])).toEqual([]);
  });

  test('a first sync with nothing still counts as the start: later meetings are new', async () => {
    expect(await unseen(me.token, [])).toEqual([]);
    expect(await unseen(me.token, ['21'])).toEqual(['21']);
  });

  test('meetings added after the start are unseen, in the order sent, until I open them', async () => {
    await unseen(me.token, ['11']);

    expect(await unseen(me.token, ['13', '11', '12'])).toEqual(['13', '12']);

    expect(dataOf(await seen(me.token, '13'))).toEqual({ ok: true });
    expect(await unseen(me.token, ['13', '11', '12'])).toEqual(['12']);
  });

  test('marking the same meeting twice is fine', async () => {
    await unseen(me.token, []);
    await seen(me.token, '31');

    expect(dataOf(await seen(me.token, '31'))).toEqual({ ok: true });
    expect(storedGids(me.user.id)).toEqual(['31']);
  });

  test('what I have seen follows the account, not the other person', async () => {
    await unseen(me.token, []);
    await unseen(other.token, []);
    await seen(me.token, '41');

    expect(await unseen(me.token, ['41'])).toEqual([]);
    expect(await unseen(other.token, ['41'])).toEqual(['41']);
  });

  test('records of meetings that are over or that I left are dropped, so coming back counts as new', async () => {
    await unseen(me.token, ['51', '52']);
    await unseen(me.token, ['52']);
    expect(storedGids(me.user.id)).toEqual(['52']);

    expect(await unseen(me.token, ['51', '52'])).toEqual(['51']);
  });

  test('an unseen meeting stays unseen across syncs', async () => {
    await unseen(me.token, []);

    expect(await unseen(me.token, ['61'])).toEqual(['61']);
    expect(await unseen(me.token, ['61'])).toEqual(['61']);
  });

  test('a repeated gid is answered once', async () => {
    await unseen(me.token, []);

    expect(await unseen(me.token, ['71', '71'])).toEqual(['71']);
  });

  test('deleting the account removes its records', async () => {
    await unseen(me.token, ['81']);
    ctx.db.prepare('DELETE FROM users WHERE id = ?').run(me.user.id);

    expect(storedGids(me.user.id)).toEqual([]);
    expect(ctx.db.prepare('SELECT COUNT(*) AS n FROM asana_meeting_state').get()).toEqual({ n: 0 });
  });
});

describe('asana meetings: who may call and with what', () => {
  test('both routes need a login', async () => {
    expect(errorCodeOf(await call(ctx, 'POST', '/asana/meetings/sync', { body: { gids: [] } }))).toBe('UNAUTHORIZED');
    expect(errorCodeOf(await call(ctx, 'POST', '/asana/meetings/seen', { body: { gid: '1' } }))).toBe('UNAUTHORIZED');
  });

  test('refuses malformed gids and oversized lists', async () => {
    const tooMany = Array.from({ length: ASANA_MEETING_LIMITS.listMax + 1 }, (_, index) => String(index));

    expect(errorCodeOf(await sync(me.token, ['has space']))).toBe('VALIDATION');
    expect(errorCodeOf(await sync(me.token, ['x'.repeat(ASANA_MEETING_LIMITS.gidMax + 1)]))).toBe('VALIDATION');
    expect(errorCodeOf(await sync(me.token, tooMany))).toBe('VALIDATION');
    expect(errorCodeOf(await sync(me.token, 'nope'))).toBe('VALIDATION');
    expect(errorCodeOf(await seen(me.token, ''))).toBe('VALIDATION');
    expect(errorCodeOf(await seen(me.token, "1'; DROP TABLE users; --"))).toBe('VALIDATION');
  });

  test('accepts a full list', async () => {
    const full = Array.from({ length: ASANA_MEETING_LIMITS.listMax }, (_, index) => String(index));
    await unseen(me.token, []);

    expect(await unseen(me.token, full)).toHaveLength(ASANA_MEETING_LIMITS.listMax);
  });

  test('one account cannot pile up records by marking endlessly', async () => {
    await unseen(me.token, []);
    for (let index = 0; index < ASANA_MEETING_LIMITS.listMax + 5; index += 1) await seen(me.token, `g${index}`);

    expect(storedGids(me.user.id)).toHaveLength(ASANA_MEETING_LIMITS.listMax);
  });
});
