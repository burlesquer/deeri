import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { createCollectionBook, type CollectionBook } from '../src/features/collections/book.js';
import { createCollectionRepository, type CollectionRepository } from '../src/features/collections/repository.js';
import { createTeamWithAdmin, createTestApp, signupAndJoin, type TestContext } from './helpers/testApp.js';

const HOUR = 60 * 60 * 1000;
const SIGNED = { strokes: [[{ x: 0.2, y: 0.5 }]], content: null };

let ctx: TestContext;
let repo: CollectionRepository;
let book: CollectionBook;
let teamId: string;
let ann: string;
let bob: string;

beforeEach(async () => {
  ctx = await createTestApp();
  const { admin, code, team } = await createTeamWithAdmin(ctx, 'U0000AAAA', 'manager_1', '픽셀팀');
  const member = await signupAndJoin(ctx, 'U0000BBBB', 'member_1', code, admin.token);
  [teamId, ann, bob] = [team.id, admin.user.id, member.user.id];
  repo = createCollectionRepository(ctx.db, 'asset');
  book = createCollectionBook(repo, ctx.clock.now);
});
afterEach(() => ctx.app.close());

const request = (replaces: string | null = null, deadline = ctx.clock.now() + 60 * HOUR) =>
  book.request({ teamId, scope: '', deadline, defaultDeadline: deadline, userIds: [ann, bob], replaces });
const sign = (id: string, userId: string) => repo.sign({ id, teamId }, userId, SIGNED, ctx.clock.now());
const stateOf = (id: string) => book.get(teamId, id).state;
const codeOf = (run: () => unknown): unknown => {
  try {
    run();
  } catch (error) {
    return (error as { code?: unknown }).code;
  }
  return null;
};

describe('collection state', () => {
  test('active until everyone signed, and active again when a signature is undone before the deadline', () => {
    const { record } = request();
    expect(stateOf(record.id)).toBe('active');
    sign(record.id, ann);
    sign(record.id, bob);
    expect(book.get(teamId, record.id)).toMatchObject({ state: 'ended', total: 2, signed: 2 });
    repo.unsign(record, bob);
    expect(stateOf(record.id)).toBe('active');
  });

  test('ends exactly at the deadline; whoever did not sign is deemed', () => {
    const { record } = request();
    sign(record.id, ann);
    ctx.clock.advance(record.deadline - ctx.clock.now() - 1);
    expect(book.get(teamId, record.id).members.map(({ status }) => status)).toEqual(['signed', 'pending']);
    ctx.clock.advance(1);
    const ended = book.get(teamId, record.id);
    expect(ended.state).toBe('ended');
    expect(ended.members.map(({ status }) => status)).toEqual(['signed', 'deemed']);
  });
});

describe('open collections', () => {
  test('lists what the full list would call open, and nothing that ended or was recalled', () => {
    const ended = request().record;
    ctx.clock.advance(ended.deadline - ctx.clock.now());
    const recalled = book.request({ teamId, scope: 'b', defaultDeadline: ctx.clock.now() + HOUR, userIds: [ann], replaces: null });
    book.recall(teamId, recalled.record.id);
    const open = book.request({ teamId, scope: 'c', defaultDeadline: ctx.clock.now() + HOUR, userIds: [ann, bob], replaces: null });
    sign(open.record.id, ann);

    expect(book.listOpen(teamId)).toEqual(book.list(teamId).filter((view) => view.open));
    expect(book.listOpen(teamId).map(({ record, state, signed }) => [record.id, state, signed])).toEqual([
      [open.record.id, 'active', 1],
    ]);

    ctx.clock.advance(HOUR);
    expect(book.listOpen(teamId)).toEqual([]);
  });
});

describe('requesting again', () => {
  test('before the deadline it is the same collection, which has to be named; everyone signs again', () => {
    const { record: first } = request();
    sign(first.id, ann);
    expect(codeOf(() => request())).toBe('COLLECTION_ACTIVE');
    expect(codeOf(() => request('something-else'))).toBe('COLLECTION_ACTIVE');

    const again = request(first.id);
    expect(again).toMatchObject({ record: { id: first.id, requestedAt: first.requestedAt }, state: 'active', signed: 0 });
    expect(book.list(teamId)).toHaveLength(1);
  });

  test('someone who signed while the manager was choosing keeps the signature', () => {
    const { record } = request();
    sign(record.id, ann);
    sign(record.id, bob);
    const deadline = record.deadline;
    const again = book.request({ teamId, scope: '', deadline, defaultDeadline: deadline, userIds: [ann, bob], replaces: record.id, resign: [ann] });
    expect(again.members.map(({ userId, status }) => [userId, status])).toEqual([
      [ann, 'pending'],
      [bob, 'signed'],
    ]);
  });

  test('so it is when everyone had signed already', () => {
    const { record: first } = request();
    sign(first.id, ann);
    sign(first.id, bob);
    expect(codeOf(() => request())).toBe('COLLECTION_ACTIVE');
    expect(request(first.id)).toMatchObject({ record: { id: first.id }, state: 'active', signed: 0 });
  });

  test('after the deadline it is a new one, and the previous one keeps its signatures', () => {
    const { record: first } = request();
    sign(first.id, ann);
    ctx.clock.advance(60 * HOUR);
    // 화면은 아직 열려 있는 줄 알았다: 새 취합을 몰래 시작하지 않는다.
    expect(codeOf(() => request(first.id))).toBe('COLLECTION_CLOSED');

    const second = request();
    expect(second.record.id).not.toBe(first.id);
    expect(second).toMatchObject({ state: 'active', total: 2, signed: 0 });
    expect(second.members.map(({ askedAgain }) => askedAgain)).toEqual([false, false]);
    expect(book.get(teamId, first.id)).toMatchObject({ state: 'ended', open: false, signed: 1 });
  });

  test('needs someone to sign and a deadline that is ahead but not too far', () => {
    const now = ctx.clock.now();
    expect(codeOf(() => request(null, now))).toBe('VALIDATION');
    expect(codeOf(() => request(null, now + 32 * 24 * HOUR))).toBe('VALIDATION');
    expect(
      codeOf(() => book.request({ teamId, scope: '', defaultDeadline: now + HOUR, userIds: [], replaces: null })),
    ).toBe('VALIDATION');
    expect(book.list(teamId)).toEqual([]);
  });
});

describe('changing the deadline', () => {
  test('signatures stay; once the deadline has passed it can only be requested again', () => {
    const { record } = request();
    sign(record.id, ann);
    const until = ctx.clock.now() + 5 * HOUR;
    expect(book.changeDeadline(teamId, record.id, until)).toMatchObject({ state: 'active', signed: 1, record: { deadline: until } });
    ctx.clock.advance(5 * HOUR);
    expect(codeOf(() => book.changeDeadline(teamId, record.id, ctx.clock.now() + HOUR))).toBe('COLLECTION_CLOSED');
  });

  test('only an open collection of the same team can be changed', () => {
    const { record } = request();
    const later = ctx.clock.now() + 2 * HOUR;
    expect(codeOf(() => book.changeDeadline('other-team', record.id, later))).toBe('COLLECTION_NOT_FOUND');
    book.recall(teamId, record.id);
    expect(codeOf(() => book.changeDeadline(teamId, record.id, later))).toBe('COLLECTION_CLOSED');
  });
});

describe('choosing who signs', () => {
  const choose = (chosen: string[], replaces: string | null = null, deadline?: number) =>
    book.request({ teamId, scope: '', deadline, defaultDeadline: ctx.clock.now() + 60 * HOUR, userIds: [ann, bob], chosen, replaces });
  const rows = (view: { members: { userId: string; status: string; askedAgain: boolean }[] }) =>
    view.members.map(({ userId, status, askedAgain }) => [userId, status, askedAgain]);

  test('only the chosen are part of a new collection', () => {
    expect(rows(choose([bob, bob]))).toEqual([[bob, 'pending', false]]);
  });

  test('while it is open, others can be added and someone who signed can be asked again; the rest is untouched', () => {
    const { record } = choose([ann]);
    sign(record.id, ann);
    const kept = repo.signature(record, ann);

    const added = choose([bob], record.id);
    expect(rows(added)).toEqual([
      [ann, 'signed', false],
      [bob, 'pending', false],
    ]);
    expect(repo.signature(record, ann)).toEqual(kept);

    expect(rows(choose([ann], record.id))).toEqual([
      [ann, 'pending', true],
      [bob, 'pending', false],
    ]);
    expect(repo.signature(record, ann)).toBeNull();
  });

  test('the deadline stays unless a new one is given', () => {
    const { record } = choose([ann]);
    ctx.clock.advance(HOUR);
    expect(choose([bob], record.id)).toMatchObject({ deadlineMoved: false, record: { deadline: record.deadline } });
    const later = record.deadline + HOUR;
    expect(choose([bob], record.id, later)).toMatchObject({ deadlineMoved: true, record: { deadline: later } });
  });

  test('someone must be chosen, and only among those who can sign', () => {
    expect(codeOf(() => choose([]))).toBe('VALIDATION');
    expect(codeOf(() => choose([ann, 'nobody']))).toBe('VALIDATION');
    expect(book.list(teamId)).toEqual([]);
    const { record } = choose([ann]);
    sign(record.id, ann);
    expect(codeOf(() => choose([ann, 'nobody'], record.id))).toBe('VALIDATION');
    expect(book.get(teamId, record.id).signed).toBe(1);
  });
});

test('whoever has nothing left to sign at the deadline is not counted as signed automatically', () => {
  const having = new Set([ann]);
  const picky = createCollectionBook(repo, ctx.clock.now, (_record, userId) => having.has(userId));
  const { record } = request();
  expect(picky.get(teamId, record.id).total).toBe(2);
  ctx.clock.advance(60 * HOUR);
  expect(picky.get(teamId, record.id).members).toMatchObject([{ userId: ann, status: 'deemed' }]);
});

describe('recalling', () => {
  test('erases its signatures; a past collection keeps its own and stays closed', () => {
    const { record: first } = request();
    sign(first.id, ann);
    ctx.clock.advance(61 * HOUR);
    const second = request();
    sign(second.record.id, bob);

    expect(book.recall(teamId, second.record.id)).toMatchObject({ total: 2, signed: 1 });

    expect(book.get(teamId, second.record.id)).toMatchObject({ state: 'recalled', signed: 0 });
    expect(book.current(teamId, '')).toMatchObject({ record: { id: first.id }, state: 'ended', open: false, signed: 1 });
  });

  test('only an active collection can be recalled', () => {
    const { record } = request();
    ctx.clock.advance(61 * HOUR);
    expect(codeOf(() => book.recall(teamId, record.id))).toBe('COLLECTION_CLOSED');
    expect(codeOf(() => book.recall('other-team', record.id))).toBe('COLLECTION_NOT_FOUND');
  });
});

describe('leaving the team', () => {
  test('an unsigned person is no longer waited for; a signature stays', () => {
    const { record } = request();
    sign(record.id, ann);
    book.memberLeft(teamId, ann);
    book.memberLeft(teamId, bob);
    expect(book.get(teamId, record.id)).toMatchObject({ state: 'ended', total: 1, signed: 1 });
  });

  test('a collection whose deadline passed keeps showing who did not sign', () => {
    const { record } = request();
    ctx.clock.advance(61 * HOUR);
    book.memberLeft(teamId, bob);
    expect(book.get(teamId, record.id).total).toBe(2);
  });
});
