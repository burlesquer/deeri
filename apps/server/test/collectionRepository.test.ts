import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import {
  createCollectionRepository,
  type CollectionRecord,
  type CollectionRepository,
} from '../src/features/collections/repository.js';
import { createTeamWithAdmin, createTestApp, type TestContext } from './helpers/testApp.js';

const STROKES = [[{ x: 0.2, y: 0.5 }]];
const WEEK = '2026-12-14';

let ctx: TestContext;
let weekly: CollectionRepository;
let assets: CollectionRepository;
let first: { teamId: string; userId: string };
let second: { teamId: string; userId: string };

beforeEach(async () => {
  ctx = await createTestApp();
  const one = await createTeamWithAdmin(ctx, 'U0000AAAA', 'manager_1', '픽셀팀');
  const two = await createTeamWithAdmin(ctx, 'U0000BBBB', 'manager_2', '다른팀');
  first = { teamId: one.team.id, userId: one.admin.user.id };
  second = { teamId: two.team.id, userId: two.admin.user.id };
  weekly = createCollectionRepository(ctx.db, 'weekly-report');
  assets = createCollectionRepository(ctx.db, 'asset');
});

afterEach(() => ctx.app.close());

const record = (id: string, overrides: Partial<CollectionRecord> = {}): CollectionRecord => ({
  id,
  teamId: first.teamId,
  scope: WEEK,
  requestedAt: 1_000,
  deadline: 5_000,
  recalledAt: null,
  ...overrides,
});

describe('collections are kept apart', () => {
  test('another team can neither read nor change a collection', () => {
    const mine = record('c-1');
    weekly.insert(mine, [first.userId]);
    const stolen = { id: mine.id, teamId: second.teamId };

    weekly.sign(stolen, first.userId, { strokes: STROKES, content: null }, 2_000);
    weekly.setDeadline(stolen, 9_000);
    weekly.addMember(stolen, second.userId);
    weekly.askAgain(stolen, first.userId, 2_000);
    weekly.recall(stolen, 2_000);

    expect(weekly.find(second.teamId, mine.id)).toBeNull();
    expect(weekly.latest(second.teamId, WEEK)).toBeNull();
    expect(weekly.list(second.teamId)).toEqual([]);
    expect(weekly.members(stolen)).toEqual([]);
    expect(weekly.find(first.teamId, mine.id)).toEqual(mine);
    expect(weekly.members(mine)).toEqual([{ userId: first.userId, signedAt: null, askedAgainAt: null }]);
  });

  test('another feature of the same team can neither read nor change a collection', () => {
    const mine = record('c-1');
    weekly.insert(mine, [first.userId]);
    weekly.sign(mine, first.userId, { strokes: STROKES, content: null }, 2_000);

    assets.recall(mine, 3_000);
    assets.unsign(mine, first.userId);

    expect(assets.find(first.teamId, mine.id)).toBeNull();
    expect(assets.latest(first.teamId, WEEK)).toBeNull();
    expect(assets.list(first.teamId)).toEqual([]);
    expect(assets.signature(mine, first.userId)).toBeNull();
    expect(weekly.find(first.teamId, mine.id)).toEqual(mine);
    expect(weekly.signature(mine, first.userId)?.signedAt).toBe(2_000);
  });

  test('each scope has its own latest collection', () => {
    weekly.insert(record('c-1'), [first.userId]);
    weekly.insert(record('c-2', { scope: '2026-12-07' }), [first.userId]);
    expect(weekly.latest(first.teamId, WEEK)?.id).toBe('c-1');
    expect(weekly.latest(first.teamId, '2026-12-07')?.id).toBe('c-2');
    expect(weekly.list(first.teamId, WEEK).map(({ id }) => id)).toEqual(['c-1']);
    expect(weekly.list(first.teamId)).toHaveLength(2);
  });
});

describe('collection records', () => {
  test('only collections that still take signatures are open: not recalled, and before the deadline', () => {
    weekly.insert(record('c-past', { scope: '2026-12-07', deadline: 2_000 }), [first.userId]);
    weekly.insert(record('c-recalled', { scope: '2026-12-21', deadline: 9_000 }), [first.userId]);
    weekly.recall({ id: 'c-recalled', teamId: first.teamId }, 1_500);
    weekly.insert(record('c-open', { deadline: 5_000 }), [first.userId]);
    weekly.insert(record('c-other-team', { teamId: second.teamId, deadline: 9_000 }), [second.userId]);
    assets.insert(record('c-other-feature', { deadline: 9_000 }), [first.userId]);

    expect(weekly.listOpen(first.teamId, 3_000).map(({ id }) => id)).toEqual(['c-open']);
    // 기한이 된 순간부터는 열려 있지 않다.
    expect(weekly.listOpen(first.teamId, 4_999).map(({ id }) => id)).toEqual(['c-open']);
    expect(weekly.listOpen(first.teamId, 5_000)).toEqual([]);
  });

  test('a recalled collection stays on the list without signatures and is no longer the latest', () => {
    weekly.insert(record('c-1'), [first.userId]);
    const later = record('c-2', { requestedAt: 2_000 });
    weekly.insert(later, [first.userId]);
    weekly.sign(later, first.userId, { strokes: STROKES, content: '[]' }, 2_500);

    weekly.recall(later, 3_000);

    expect(weekly.latest(first.teamId, WEEK)?.id).toBe('c-1');
    expect(weekly.list(first.teamId).map(({ id, recalledAt }) => [id, recalledAt])).toEqual([
      ['c-2', 3_000],
      ['c-1', null],
    ]);
    expect(weekly.signature(later, first.userId)).toBeNull();
  });

  test('a signature keeps its strokes and content until it is undone', () => {
    const mine = record('c-1');
    weekly.insert(mine, [first.userId]);
    weekly.sign(mine, first.userId, { strokes: STROKES, content: '{"a":1}' }, 2_000);
    expect(weekly.signature(mine, first.userId)).toEqual({ signedAt: 2_000, strokes: STROKES, content: '{"a":1}' });
    weekly.unsign(mine, first.userId);
    expect(weekly.signature(mine, first.userId)).toBeNull();
    expect(weekly.members(mine)).toEqual([{ userId: first.userId, signedAt: null, askedAgainAt: null }]);
  });

  test('asking again drops the signature and is remembered until the next one', () => {
    const mine = record('c-1');
    weekly.insert(mine, [first.userId]);
    weekly.sign(mine, first.userId, { strokes: STROKES, content: null }, 2_000);
    weekly.askAgain(mine, first.userId, 3_000);
    expect(weekly.members(mine)).toEqual([{ userId: first.userId, signedAt: null, askedAgainAt: 3_000 }]);
    weekly.sign(mine, first.userId, { strokes: STROKES, content: null }, 4_000);
    expect(weekly.members(mine)).toEqual([{ userId: first.userId, signedAt: 4_000, askedAgainAt: null }]);
  });
});
