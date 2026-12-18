import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import type {
  AssetCollectionDetailDto,
  AssetCollectionMemberDto,
  AssetMyCollectionsDto,
  AssetMySheetDto,
  AssetSignatureDto,
  AssetTeamDto,
  CollectionListDto,
} from '@deeri/shared';
import { addItem, confirm, createAssetTeam, overview, teamView, type AssetTeam } from './helpers/assets.js';
import { call, createTeamWithAdmin, signupAndJoin, dataOf, errorCodeOf, teamInvariantViolations } from './helpers/testApp.js';
import { flush, HOUR, kst } from './helpers/welfare.js';

const START = kst(2026, 6, 15, 10);
const DEADLINE = START + 60 * HOUR;
const BASE = '/assets/admin/collections';

let team: AssetTeam;
beforeEach(async () => {
  team = await createAssetTeam(START);
});
afterEach(async () => {
  expect(teamInvariantViolations(team.ctx.db)).toEqual([]);
  await team.ctx.app.close();
});

const mgr = () => team.manager.token;
const mem = () => team.member.token;
const iso = (at: number) => new Date(at).toISOString();
const request = (body: object = {}, token = mgr()) => call<AssetTeamDto>(team.ctx, 'POST', BASE, { token, body });
const started = async (body: object = {}): Promise<string> => dataOf(await request(body)).collection?.id ?? '';
const changeDeadline = (id: string, at: number, token = mgr()) =>
  call<AssetTeamDto>(team.ctx, 'PUT', `${BASE}/${id}/deadline`, { token, body: { deadline: iso(at) } });
const recall = (id: string, token = mgr()) => call<AssetTeamDto>(team.ctx, 'POST', `${BASE}/${id}/recall`, { token });
const list = (token = mgr()) => call<CollectionListDto>(team.ctx, 'GET', BASE, { token });
const detail = (id: string, token = mgr()) => call<AssetCollectionDetailDto>(team.ctx, 'GET', `${BASE}/${id}`, { token });
const sheet = (id: string, userId: string, token = mgr()) =>
  call<AssetCollectionMemberDto>(team.ctx, 'GET', `${BASE}/${id}/members/${userId}`, { token });
const myPast = (token: string) => call<AssetMyCollectionsDto>(team.ctx, 'GET', '/assets/collections', { token });
const mySigned = (id: string, token: string) =>
  call<AssetSignatureDto>(team.ctx, 'GET', `/assets/signature?collectionId=${id}`, { token });
const mySheet = (id: string, token: string) =>
  call<AssetMySheetDto>(team.ctx, 'GET', `/assets/collections/${id}`, { token });
const codesOf = (sheet: AssetMySheetDto) => sheet.assets?.map(({ assetCode }) => assetCode);
const firstLines = () => team.ctx.sender.notifications.map(({ slackId, text }) => [slackId, text.split('\n')[0]]);
const forgetDms = async () => {
  await flush();
  team.ctx.sender.notifications.length = 0;
};

describe('requesting', () => {
  test('without a deadline it is 60 hours; a chosen one is kept', async () => {
    const first = dataOf(await request()).collection;
    expect(first).toMatchObject({ state: 'active', total: 2, signed: 0, deadline: iso(DEADLINE), active: true });

    const chosen = dataOf(await request({ deadline: iso(START + 5 * HOUR), replaces: first?.id })).collection;
    expect(chosen).toMatchObject({ deadline: iso(START + 5 * HOUR) });
    expect(errorCodeOf(await request({ deadline: iso(START), replaces: chosen?.id }))).toBe('VALIDATION');
  });

  test('before the deadline it is the same collection, which has to be named; after it a new one', async () => {
    dataOf(await addItem(team.ctx, mem()));
    const first = await started();
    dataOf(await confirm(team.ctx, mem()));
    expect(errorCodeOf(await request())).toBe('COLLECTION_ACTIVE');

    expect(await started({ replaces: first })).toBe(first);
    expect((await overview(team.ctx, mem())).myStatus).toBe('pending');
    dataOf(await confirm(team.ctx, mem()));
    team.ctx.clock.advance(61 * HOUR);
    expect(errorCodeOf(await request({ replaces: first }))).toBe('COLLECTION_CLOSED');

    const second = await started();
    expect(dataOf(await list()).collections.map(({ id, state, open, signed }) => [id, state, open, signed])).toEqual([
      [second, 'active', true, 0],
      [first, 'ended', false, 1],
    ]);
  });
});

describe('managing', () => {
  test('a new deadline keeps signatures and tells only those who have not signed; a past one stays closed', async () => {
    const id = await started();
    dataOf(await confirm(team.ctx, mem()));
    await forgetDms();

    const view = dataOf(await changeDeadline(id, START + 70 * HOUR));
    await flush();

    expect(view.collection).toMatchObject({ state: 'active', signed: 1 });
    expect(firstLines()).toEqual([['U0000AAAA', '자산 서명 기한이 바뀌었습니다.']]);
    team.ctx.clock.advance(71 * HOUR);
    expect((await overview(team.ctx, mgr())).myStatus).toBe('deemed');
    expect(errorCodeOf(await changeDeadline(id, START + 80 * HOUR))).toBe('COLLECTION_CLOSED');
  });

  test('recalling removes the signatures and tells everyone', async () => {
    const id = await started();
    dataOf(await confirm(team.ctx, mem()));
    await forgetDms();

    expect(dataOf(await recall(id)).collection).toBeNull();
    await flush();

    expect(firstLines()).toEqual([
      ['U0000AAAA', '자산 취합 요청이 회수됐습니다.'],
      ['U0000BBBB', '자산 취합 요청이 회수됐습니다.'],
    ]);
    expect(await overview(team.ctx, mem())).toMatchObject({ myStatus: null, badge: false });
    expect(dataOf(await list()).collections).toMatchObject([{ id, state: 'recalled', signed: 0 }]);
    expect(dataOf(await myPast(mem())).collections).toEqual([]);
    expect(errorCodeOf(await recall(id))).toBe('COLLECTION_CLOSED');
  });

});

describe('choosing who signs', () => {
  test('in the same collection only the chosen sign anew and are told', async () => {
    dataOf(await addItem(team.ctx, mem()));
    const id = await started();
    dataOf(await confirm(team.ctx, mem()));
    dataOf(await confirm(team.ctx, mgr()));
    const kept = dataOf(await sheet(id, team.member.user.id)).signature;
    team.ctx.clock.advance(HOUR);
    await forgetDms();

    const view = dataOf(await request({ userIds: [team.manager.user.id], replaces: id }));
    await flush();

    expect(view.collection).toMatchObject({ id, state: 'active', signed: 1, total: 2, deadline: iso(DEADLINE) });
    expect(view.members.map(({ nickname, status, askedAgain }) => [nickname, status, askedAgain])).toEqual([
      ['manager_1', 'pending', true],
      ['member_1', 'confirmed', false],
    ]);
    expect(firstLines()).toEqual([['U0000AAAA', '자산 취합을 다시 요청했습니다. 새로 서명해 주세요.']]);
    expect(dataOf(await sheet(id, team.member.user.id)).signature).toEqual(kept);
    expect(dataOf(await list()).collections).toHaveLength(1);
  });

  test('someone who joined later can be added; those still waiting hear of a moved deadline', async () => {
    const id = await started();
    dataOf(await confirm(team.ctx, mgr()));
    const late = await signupAndJoin(team.ctx, 'U0000CCCC', 'late_one', team.code, mgr());
    await forgetDms();

    const view = dataOf(await request({ userIds: [late.user.id], replaces: id, deadline: iso(START + 70 * HOUR) }));
    await flush();

    expect(view.collection).toMatchObject({ id, total: 3, signed: 1 });
    expect(firstLines()).toEqual([
      ['U0000BBBB', '자산 서명 기한이 바뀌었습니다.'],
      ['U0000CCCC', '📦 자산 취합 요청이 왔습니다.'],
    ]);
    dataOf(await confirm(team.ctx, late.token));
  });

  test('after the deadline a new collection is only for the chosen', async () => {
    const first = await started();
    dataOf(await confirm(team.ctx, mgr()));
    team.ctx.clock.advance(61 * HOUR);
    await forgetDms();

    expect(dataOf(await request({ userIds: [team.member.user.id] })).collection).toMatchObject({ state: 'active', total: 1, signed: 0 });
    await flush();
    expect(firstLines()).toEqual([['U0000BBBB', '📦 자산 취합 요청이 왔습니다.']]);
    expect(await overview(team.ctx, mem())).toMatchObject({ badge: true, askedAgain: false });
    expect(await overview(team.ctx, mgr())).toMatchObject({ badge: false, myStatus: null });
    dataOf(await confirm(team.ctx, mem()));
    expect(dataOf(await detail(first)).members.map(({ status }) => status)).toEqual(['signed', 'deemed']);
  });

  test('is only among people now in the team', async () => {
    const id = await started();
    expect(errorCodeOf(await request({ userIds: ['nobody'], replaces: id }))).toBe('VALIDATION');
    expect(errorCodeOf(await request({ userIds: [], replaces: id }))).toBe('VALIDATION');
    dataOf(await call(team.ctx, 'POST', '/teams/mine/leave', { token: mem(), body: {} }));
    expect(errorCodeOf(await request({ userIds: [team.member.user.id], replaces: id }))).toBe('VALIDATION');
    expect((await teamView(team.ctx, mgr())).collection).toMatchObject({ id, state: 'active' });
  });
});

describe('looking back', () => {
  test('a past collection keeps the list and the signature of that time, for the manager and for me', async () => {
    dataOf(await addItem(team.ctx, mem(), { assetCode: 'OLD-1' }));
    const first = await started();
    dataOf(await confirm(team.ctx, mem()));
    team.ctx.clock.advance(61 * HOUR);
    const second = await started();
    dataOf(await addItem(team.ctx, mem(), { assetCode: 'NEW-1' }));

    const past = dataOf(await detail(first));
    expect(past.members.map(({ nickname, status, assetCount, left }) => [nickname, status, assetCount, left])).toEqual([
      ['manager_1', 'deemed', null, false],
      ['member_1', 'signed', 1, false],
    ]);
    const signed = dataOf(await sheet(first, team.member.user.id));
    expect(signed.signature?.assets?.map(({ assetCode }) => assetCode)).toEqual(['OLD-1']);
    expect(dataOf(await sheet(first, team.manager.user.id)).signature).toBeNull();

    expect(dataOf(await myPast(mem())).collections.map(({ id, status }) => [id, status])).toEqual([
      [second, 'pending'],
      [first, 'signed'],
    ]);
    expect(dataOf(await mySigned(first, mem()))).toEqual(signed.signature);
    expect(errorCodeOf(await mySigned(second, mem()))).toBe('ASSET_NOT_FOUND');
  });

  test('I see my own list as it was, signed or signed automatically, without what I added later', async () => {
    dataOf(await addItem(team.ctx, mem(), { assetCode: 'OLD-1' }));
    dataOf(await addItem(team.ctx, mgr(), { assetCode: 'OLD-2' }));
    const id = await started();
    dataOf(await confirm(team.ctx, mem()));
    team.ctx.clock.advance(60 * HOUR);
    dataOf(await addItem(team.ctx, mem(), { assetCode: 'NEW-1' }));
    dataOf(await addItem(team.ctx, mgr(), { assetCode: 'NEW-2' }));

    const signed = dataOf(await mySheet(id, mem()));
    expect(codesOf(signed)).toEqual(['OLD-1']);
    expect(signed.signature?.strokes.length).toBeGreaterThan(0);
    const deemed = dataOf(await mySheet(id, mgr()));
    expect(codesOf(deemed)).toEqual(['OLD-2']);
    expect(deemed.signature).toBeNull();
  });

  test('my list of a collection that was recalled, is unknown or belongs to another team is not found', async () => {
    const id = await started();
    const other = await createTeamWithAdmin(team.ctx, 'U0000EEEE', 'other_admin', '다른팀');
    expect(errorCodeOf(await mySheet(id, other.admin.token))).toBe('ASSET_NOT_FOUND');
    expect(errorCodeOf(await mySheet('nope', mem()))).toBe('ASSET_NOT_FOUND');
    dataOf(await recall(id));
    expect(errorCodeOf(await mySheet(id, mem()))).toBe('ASSET_NOT_FOUND');
  });

  test('a former asset manager never gets the shared rows of a past signature', async () => {
    dataOf(await addItem(team.ctx, mgr(), { scope: 'shared' }));
    const id = await started();
    dataOf(await confirm(team.ctx, mgr()));
    dataOf(await confirm(team.ctx, mem()));
    team.ctx.clock.advance(60 * HOUR);
    dataOf(
      await call(team.ctx, 'POST', '/teams/mine/asset-manager', { token: mgr(), body: { userId: team.member.user.id } }),
    );

    expect(dataOf(await mySigned(id, mgr())).assets).toEqual([]);
    expect(dataOf(await mySheet(id, mgr()))).toMatchObject({ assets: [], signature: { assets: [] } });
    expect(dataOf(await sheet(id, team.manager.user.id, mem())).signature?.assets).toHaveLength(1);
  });

  test('someone who signed and left stays in that collection, marked as left', async () => {
    dataOf(await addItem(team.ctx, mem()));
    const id = await started();
    dataOf(await confirm(team.ctx, mem()));
    dataOf(await call(team.ctx, 'POST', '/teams/mine/leave', { token: mem(), body: {} }));

    expect(dataOf(await detail(id)).members[1]).toMatchObject({ nickname: 'member_1', status: 'signed', left: true });
    expect(dataOf(await sheet(id, team.member.user.id)).signature?.assets).toHaveLength(1);
    expect((await teamView(team.ctx, mgr())).members.map(({ nickname }) => nickname)).toEqual(['manager_1']);
    expect(errorCodeOf(await mySigned(id, mem()))).toBe('NOT_IN_TEAM');
  });
});

describe('who may do it', () => {
  test('another team cannot see or touch it, and an ordinary member may not manage it', async () => {
    const id = await started();
    dataOf(await confirm(team.ctx, mem()));
    const other = await createTeamWithAdmin(team.ctx, 'U0000EEEE', 'other_admin', '다른팀');
    const codes = async (token: string) =>
      [
        await detail(id, token),
        await sheet(id, team.member.user.id, token),
        await changeDeadline(id, DEADLINE + HOUR, token),
        await recall(id, token),
      ].map(errorCodeOf);

    expect(await codes(other.admin.token)).toEqual(Array(4).fill('COLLECTION_NOT_FOUND'));
    expect(dataOf(await list(other.admin.token)).collections).toEqual([]);
    expect(dataOf(await myPast(other.admin.token)).collections).toEqual([]);
    expect(errorCodeOf(await mySigned(id, other.admin.token))).toBe('ASSET_NOT_FOUND');
    expect(await codes(mem())).toEqual(Array(4).fill('FORBIDDEN'));
    expect(errorCodeOf(await list(mem()))).toBe('FORBIDDEN');
    expect(errorCodeOf(await request({}, mem()))).toBe('FORBIDDEN');
    expect((await teamView(team.ctx, mgr())).collection).toMatchObject({ id, state: 'active', signed: 1 });
  });

  test('a weekly report collection is not an asset collection', async () => {
    const weekly = dataOf(
      await call<{ week: { collection: { id: string } | null } }>(team.ctx, 'POST', '/weekly-report/admin/collections', {
        token: mgr(),
        body: {},
      }),
    ).week.collection?.id;

    expect(errorCodeOf(await detail(weekly ?? ''))).toBe('COLLECTION_NOT_FOUND');
    expect((await teamView(team.ctx, mgr())).collection).toBeNull();
  });
});
