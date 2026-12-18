import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import type { SessionResult } from '@deeri/shared';
import {
  addItem,
  addReissue,
  confirm,
  createAssetTeam,
  itemBody,
  memberDetail,
  mine,
  mySignature,
  overview,
  sendCollection,
  STROKES,
  SUBMIT_WINDOW,
  teamView,
  type AssetTeam,
} from './helpers/assets.js';
import {
  call,
  createTeamWithAdmin,
  dataOf,
  errorCodeOf,
  PASSWORD,
  signupAndJoin,
  teamInvariantViolations,
} from './helpers/testApp.js';
import { countRows, flush, HOUR, kst } from './helpers/welfare.js';

/** 2026-06-15 10:00 KST에 보내면 기한은 60시간 뒤인 2026-06-17 22:00 KST */
const START = kst(2026, 6, 15, 10);
const MINUTE = 60 * 1000;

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
const iso = (epochMs: number) => new Date(epochMs).toISOString();
const statusesOf = async (token = mgr()) =>
  Object.fromEntries((await teamView(team.ctx, token)).members.map((m) => [m.nickname, m.status]));
const dms = () => team.ctx.sender.notifications;
const signatureOf = async (userId: string, token = mgr()) =>
  dataOf(await memberDetail(team.ctx, token, userId)).signature;
const assignAssetManager = async (userId: string) =>
  dataOf(await call(team.ctx, 'POST', '/teams/mine/asset-manager', { token: mgr(), body: { userId } }));

describe('before any collection', () => {
  test('there is nothing to confirm', async () => {
    expect(await overview(team.ctx, mem())).toEqual({
      isManager: false,
      managerNickname: 'manager_1',
      collection: null,
      myStatus: null,
      confirmedAt: null,
      askedAgain: false,
      badge: false,
    });
    expect((await overview(team.ctx, mgr())).isManager).toBe(true);
    expect(errorCodeOf(await confirm(team.ctx, mem()))).toBe('ASSET_SUBMIT_CLOSED');
  });

  test('the team view lists every member with counts; the manager may send and download', async () => {
    dataOf(await addItem(team.ctx, mem()));
    dataOf(await addReissue(team.ctx, mem()));
    dataOf(await addItem(team.ctx, mgr(), { scope: 'shared' }));
    dataOf(await addReissue(team.ctx, mgr(), { scope: 'shared' }));
    dataOf(await addItem(team.ctx, mgr()));

    expect(await teamView(team.ctx, mgr())).toEqual({
      collection: null,
      members: [
        {
          userId: team.manager.user.id,
          nickname: 'manager_1',
          name: team.manager.user.name,
          character: team.manager.user.character,
          status: null,
          confirmedAt: null,
          askedAgain: false,
          listChanged: false,
          assetCount: 3,
          sharedCount: 2,
        },
        {
          userId: team.member.user.id,
          nickname: 'member_1',
          name: team.member.user.name,
          character: team.member.user.character,
          status: null,
          confirmedAt: null,
          askedAgain: false,
          listChanged: false,
          assetCount: 2,
          sharedCount: 0,
        },
      ],
      canSend: true,
      ledgerReady: false,
      counts: { assets: 5, reissues: 2 },
    });
  });

  test('the asset manager comes first, then everyone in join order', async () => {
    const third = await signupAndJoin(team.ctx, 'U0000CCCC', 'member_2', team.code, mgr());
    const fourth = await signupAndJoin(team.ctx, 'U0000DDDD', 'member_3', team.code, mgr());
    dataOf(await addItem(team.ctx, mgr(), { scope: 'shared' }));

    await assignAssetManager(third.user.id);
    // 팀 관리자가 바뀌어도 순서는 그대로다.
    dataOf(await call(team.ctx, 'POST', '/teams/mine/transfer', { token: mgr(), body: { userId: fourth.user.id } }));

    const view = await teamView(team.ctx, third.token);
    expect(view.members.map((m) => [m.nickname, m.assetCount, m.sharedCount])).toEqual([
      ['member_2', 1, 1],
      ['manager_1', 0, 0],
      ['member_1', 0, 0],
      ['member_3', 0, 0],
    ]);
  });
});

describe('sending a collection', () => {
  test('every current member becomes pending with a 60-hour deadline, and gets a DM', async () => {
    const res = await sendCollection(team.ctx, mgr());
    await flush();

    expect(res.status).toBe(200);
    const view = dataOf(res);
    expect(view.collection).toEqual({
      id: expect.any(String),
      requestedAt: iso(START),
      deadline: iso(kst(2026, 6, 17, 22)),
      active: true,
      scope: '',
      state: 'active',
      open: true,
      total: 2,
      signed: 0,
    });
    expect(view.members.map((m) => [m.nickname, m.status, m.confirmedAt])).toEqual([
      ['manager_1', 'pending', null],
      ['member_1', 'pending', null],
    ]);
    expect(view.canSend).toBe(false);
    expect(view.ledgerReady).toBe(false);
    expect(await teamView(team.ctx, mgr())).toEqual(view);
    expect(dms().map((dm) => dm.slackId).sort()).toEqual(['U0000AAAA', 'U0000BBBB']);
    expect(dms()[0]?.text).toContain('자산 취합 요청');
    expect(dms()[0]?.text).toContain('2026년 6월 17일 22:00');
  });

  test('the member sees the request: a badge and pending', async () => {
    dataOf(await sendCollection(team.ctx, mgr()));

    expect(await overview(team.ctx, mem())).toEqual({
      isManager: false,
      managerNickname: 'manager_1',
      collection: {
        id: expect.any(String),
        requestedAt: iso(START),
        deadline: iso(kst(2026, 6, 17, 22)),
        active: true,
        scope: '',
        state: 'active',
        open: true,
        total: 2,
        signed: 0,
      },
      myStatus: 'pending',
      confirmedAt: null,
      askedAgain: false,
      badge: true,
    });
  });

  test('only the asset manager may use /assets/admin/*', async () => {
    expect(errorCodeOf(await sendCollection(team.ctx, mem()))).toBe('FORBIDDEN');
    expect(errorCodeOf(await call(team.ctx, 'GET', '/assets/admin/team', { token: mem() }))).toBe('FORBIDDEN');
    expect(errorCodeOf(await memberDetail(team.ctx, mem(), team.member.user.id))).toBe('FORBIDDEN');
    expect(errorCodeOf(await call(team.ctx, 'GET', '/assets/admin/ledger', { token: mem() }))).toBe('FORBIDDEN');
    expect((await call(team.ctx, 'GET', '/assets/admin/team')).status).toBe(401);
    expect(countRows(team.ctx, 'collections')).toBe(0);
  });

  test('a DM failure does not fail the request', async () => {
    team.ctx.sender.failNotifications = true;

    const res = await sendCollection(team.ctx, mgr());
    await flush();

    expect(res.status).toBe(200);
    expect(await statusesOf()).toEqual({ manager_1: 'pending', member_1: 'pending' });
  });

  test('while it is active a second one is refused; once everyone confirmed it may be sent again', async () => {
    dataOf(await sendCollection(team.ctx, mgr()));

    expect(errorCodeOf(await sendCollection(team.ctx, mgr()))).toBe('ASSET_COLLECTION_ACTIVE');
    dataOf(await confirm(team.ctx, mem()));
    expect(errorCodeOf(await sendCollection(team.ctx, mgr()))).toBe('ASSET_COLLECTION_ACTIVE');
    dataOf(await confirm(team.ctx, mgr()));

    const ended = await teamView(team.ctx, mgr());
    expect(ended.collection?.active).toBe(false);
    expect(ended.canSend).toBe(true);
    team.ctx.clock.advance(HOUR);
    const again = dataOf(await sendCollection(team.ctx, mgr()));
    expect(again.collection).toMatchObject({ id: ended.collection?.id, deadline: iso(START + 61 * HOUR), active: true });
    expect(await statusesOf()).toEqual({ manager_1: 'pending', member_1: 'pending' });
  });

  test('after the deadline a new collection starts with no signatures; the previous one keeps its own', async () => {
    dataOf(await sendCollection(team.ctx, mgr()));
    dataOf(await confirm(team.ctx, mem()));
    dataOf(await confirm(team.ctx, mgr()));
    expect(await signatureOf(team.member.user.id)).not.toBeNull();
    team.ctx.clock.advance(61 * HOUR);

    dataOf(await sendCollection(team.ctx, mgr()));

    expect(await overview(team.ctx, mem())).toMatchObject({ myStatus: 'pending', confirmedAt: null, badge: true });
    expect(await signatureOf(team.member.user.id)).toBeNull();
    expect(countRows(team.ctx, 'collections')).toBe(2);
    expect(countRows(team.ctx, 'collection_members')).toBe(4);
    expect(countRows(team.ctx, 'collection_members', 'strokes IS NOT NULL')).toBe(2);
  });

  test('someone who joins later is listed but is not a target; someone who leaves drops out', async () => {
    dataOf(await sendCollection(team.ctx, mgr()));
    const late = await signupAndJoin(team.ctx, 'U0000CCCC', 'late_one', team.code, mgr());

    expect(await overview(team.ctx, late.token)).toMatchObject({
      collection: { active: true },
      myStatus: null,
      confirmedAt: null,
      badge: false,
    });
    expect(errorCodeOf(await confirm(team.ctx, late.token))).toBe('ASSET_SUBMIT_CLOSED');
    expect((await addItem(team.ctx, late.token)).status).toBe(200);
    expect(await statusesOf()).toEqual({ manager_1: 'pending', member_1: 'pending', late_one: null });

    dataOf(await call(team.ctx, 'POST', '/teams/mine/leave', { token: mem() }));

    expect(await statusesOf()).toEqual({ manager_1: 'pending', late_one: null });
    dataOf(await confirm(team.ctx, mgr()));
    expect((await teamView(team.ctx, mgr())).canSend).toBe(true);
  });

  test('another team has its own collection and members', async () => {
    const other = await createTeamWithAdmin(team.ctx, 'U0000EEEE', 'other_admin', '다른팀');
    dataOf(await addItem(team.ctx, mem()));
    dataOf(await sendCollection(team.ctx, mgr()));

    const theirs = await teamView(team.ctx, other.admin.token);
    expect(theirs.collection).toBeNull();
    expect(theirs.members.map((m) => [m.nickname, m.status])).toEqual([['other_admin', null]]);
    expect(theirs.counts).toEqual({ assets: 0, reissues: 0 });
    expect(await overview(team.ctx, other.admin.token)).toMatchObject({ collection: null, badge: false });
    expect(errorCodeOf(await memberDetail(team.ctx, other.admin.token, team.member.user.id))).toBe('ASSET_NOT_FOUND');
    expect(errorCodeOf(await memberDetail(team.ctx, mgr(), other.admin.user.id))).toBe('ASSET_NOT_FOUND');
  });
});

describe('confirming', () => {
  let itemId: string;
  beforeEach(async () => {
    itemId = dataOf(await addItem(team.ctx, mem())).assets[0]?.id ?? '';
    dataOf(await sendCollection(team.ctx, mgr()));
    await flush();
    dms().length = 0;
    team.ctx.clock.advance(HOUR);
  });

  const writes = (token: string, id = itemId, scope = 'mine') => ({
    add: () => addItem(team.ctx, token, { scope, assetCode: 'NEW-1' }),
    edit: () => call(team.ctx, 'PUT', `/assets/items/${id}`, { token, body: itemBody({ scope, note: '고침' }) }),
    remove: () => call(team.ctx, 'DELETE', `/assets/items/${id}`, { token }),
  });

  test('signing confirms me: no badge, and the collection stays active for the others', async () => {
    const res = await confirm(team.ctx, mem());

    expect(res.status).toBe(200);
    expect(dataOf(res)).toMatchObject({
      collection: { active: true },
      myStatus: 'confirmed',
      confirmedAt: iso(START + HOUR),
      badge: false,
    });
    expect(errorCodeOf(await confirm(team.ctx, mem()))).toBe('ASSET_SUBMIT_CLOSED');
    expect((await overview(team.ctx, mgr())).badge).toBe(true);
    const view = await teamView(team.ctx, mgr());
    expect(view.members.map((m) => [m.nickname, m.status, m.confirmedAt])).toEqual([
      ['manager_1', 'pending', null],
      ['member_1', 'confirmed', iso(START + HOUR)],
    ]);
  });

  test('the signature is validated and stored as drawn', async () => {
    expect(errorCodeOf(await confirm(team.ctx, mem(), { strokes: [], assetIds: [itemId] }))).toBe('VALIDATION');
    expect(errorCodeOf(await confirm(team.ctx, mem(), { strokes: [[{ x: 2, y: 0 }]], assetIds: [itemId] }))).toBe(
      'VALIDATION',
    );
    expect(errorCodeOf(await confirm(team.ctx, mem(), STROKES))).toBe('VALIDATION');
    expect(await signatureOf(team.member.user.id)).toBeNull();

    dataOf(await confirm(team.ctx, mem()));

    expect(await signatureOf(team.member.user.id)).toEqual({
      userId: team.member.user.id,
      signedAt: iso(START + HOUR),
      strokes: STROKES.strokes,
      assets: (await mine(team.ctx, mem())).assets,
    });
  });

  describe('the signed list', () => {
    test('the signature keeps the list exactly as /assets/mine returned it when signing', async () => {
      dataOf(await addReissue(team.ctx, mem(), { serial: 'B-R' }));
      const signedList = (await mine(team.ctx, mem())).assets;
      expect(signedList).toHaveLength(2);

      dataOf(await confirm(team.ctx, mem()));

      const own = dataOf(await mySignature(team.ctx, mem()));
      expect(own).toEqual({
        userId: team.member.user.id,
        signedAt: iso(START + HOUR),
        strokes: STROKES.strokes,
        assets: signedList,
      });
      expect(await signatureOf(team.member.user.id)).toEqual(own);
    });

    test('for the asset manager it is their own assets followed by the shared ones', async () => {
      dataOf(await addItem(team.ctx, mgr(), { scope: 'shared', assetCode: 'S-1' }));
      dataOf(await addItem(team.ctx, mgr(), { assetCode: 'A-1' }));

      dataOf(await confirm(team.ctx, mgr()));

      const signed = dataOf(await mySignature(team.ctx, mgr()));
      expect(signed.assets?.map((asset) => [asset.assetCode, asset.ownerLabel])).toEqual([
        ['A-1', `manager_1 (${team.manager.user.name})`],
        ['S-1', '공용'],
      ]);
    });

    test('editing after the deadline does not change what was signed, and the manager is told', async () => {
      dataOf(await confirm(team.ctx, mem()));
      dataOf(await confirm(team.ctx, mgr()));
      team.ctx.clock.advance(SUBMIT_WINDOW);
      const signed = dataOf(await mySignature(team.ctx, mem()));

      dataOf(await addItem(team.ctx, mem(), { assetCode: 'NEW-1' }));
      dataOf(await call(team.ctx, 'PUT', `/assets/items/${itemId}`, { token: mem(), body: itemBody({ note: '고침' }) }));
      dataOf(await call(team.ctx, 'DELETE', `/assets/items/${itemId}`, { token: mem() }));

      expect((await mine(team.ctx, mem())).assets.map((asset) => asset.assetCode)).toEqual(['NEW-1']);
      expect(dataOf(await mySignature(team.ctx, mem()))).toEqual(signed);
      expect(signed.assets?.map((asset) => [asset.id, asset.note])).toEqual([[itemId, '']]);
      // 자산 관리자가 보는 것도 같다: 지금의 목록과 서명한 목록은 따로다.
      const detail = dataOf(await memberDetail(team.ctx, mgr(), team.member.user.id));
      expect(detail.signature).toEqual(signed);
      expect(detail.assets.map((asset) => asset.assetCode)).toEqual(['NEW-1']);
      expect((await teamView(team.ctx, mgr())).members.map((m) => [m.nickname, m.status, m.listChanged])).toEqual([
        ['manager_1', 'confirmed', false],
        ['member_1', 'confirmed', true],
      ]);
    });

    test('an empty list can be signed and comes back as an empty array', async () => {
      dataOf(await confirm(team.ctx, mgr(), { ...STROKES, assetIds: [] }));

      expect(dataOf(await mySignature(team.ctx, mgr())).assets).toEqual([]);
    });

    test('a signature stored before lists were kept comes back with null, not an empty list', async () => {
      dataOf(await confirm(team.ctx, mem()));
      team.ctx.db.prepare('UPDATE collection_members SET content = NULL').run();

      expect(dataOf(await mySignature(team.ctx, mem()))).toMatchObject({ strokes: STROKES.strokes, assets: null });
      expect(await signatureOf(team.member.user.id)).toMatchObject({ assets: null });
    });

    describe('the sheet that was signed must be the current list', () => {
      let secondId: string;
      beforeEach(async () => {
        secondId = dataOf(await addItem(team.ctx, mem(), { assetCode: 'B-2' })).assets[1]?.id ?? '';
      });
      const sign = (assetIds: string[], token = mem()) => confirm(team.ctx, token, { ...STROKES, assetIds });

      test.each([
        ['a row is missing', () => [itemId]],
        ['there is an extra row', () => [itemId, secondId, 'ghost']],
        ['a row is a different asset', () => [itemId, 'ghost']],
        ['the order differs', () => [secondId, itemId]],
        ['the sheet was empty', () => []],
      ])('when %s it is refused with ASSET_LIST_CHANGED and nothing is stored', async (_, ids) => {
        const res = await sign(ids());

        expect(res.status).toBe(409);
        expect(errorCodeOf(res)).toBe('ASSET_LIST_CHANGED');
        expect((await overview(team.ctx, mem())).myStatus).toBe('pending');
        expect(countRows(team.ctx, 'collection_members', 'signed_at IS NOT NULL OR strokes IS NOT NULL OR content IS NOT NULL')).toBe(0);
      });

      test('a list that changed between drawing the sheet and signing is refused; the fresh one is accepted', async () => {
        const drawn = [itemId, secondId];
        dataOf(await call(team.ctx, 'DELETE', `/assets/items/${secondId}`, { token: mem() }));

        expect(errorCodeOf(await sign(drawn))).toBe('ASSET_LIST_CHANGED');
        expect((await sign([itemId])).status).toBe(200);
        expect(dataOf(await mySignature(team.ctx, mem())).assets?.map((asset) => asset.id)).toEqual([itemId]);
      });

      test('for the asset manager the sheet includes the shared rows, in list order', async () => {
        const sharedId = dataOf(await addItem(team.ctx, mgr(), { scope: 'shared', assetCode: 'S-1' })).assets[0]?.id ?? '';
        const ownId = dataOf(await addItem(team.ctx, mgr(), { assetCode: 'A-1' })).assets[0]?.id ?? '';

        expect(errorCodeOf(await sign([ownId], mgr()))).toBe('ASSET_LIST_CHANGED');
        expect(errorCodeOf(await sign([sharedId, ownId], mgr()))).toBe('ASSET_LIST_CHANGED');
        expect((await sign([ownId, sharedId], mgr())).status).toBe(200);
      });

      test('the state is checked first: someone with nothing to sign gets ASSET_SUBMIT_CLOSED', async () => {
        dataOf(await confirm(team.ctx, mem()));

        expect(errorCodeOf(await sign(['ghost']))).toBe('ASSET_SUBMIT_CLOSED');
      });
    });

    test('unconfirming deletes the stored list together with the strokes; signing again stores the new list', async () => {
      dataOf(await confirm(team.ctx, mem()));

      dataOf(await addItem(team.ctx, mem(), { assetCode: 'NEW-1' }));

      expect(countRows(team.ctx, 'collection_members', 'strokes IS NOT NULL OR content IS NOT NULL')).toBe(0);
      expect(errorCodeOf(await mySignature(team.ctx, mem()))).toBe('ASSET_NOT_FOUND');
      dataOf(await confirm(team.ctx, mem()));
      expect(dataOf(await mySignature(team.ctx, mem())).assets?.map((asset) => asset.assetCode)).toEqual([
        'WNB1000271',
        'NEW-1',
      ]);
    });
  });

  describe('GET /assets/signature', () => {
    test('is not found unless I am confirmed: pending, deemed, not a target', async () => {
      const late = await signupAndJoin(team.ctx, 'U0000CCCC', 'late_one', team.code, mgr());

      expect(errorCodeOf(await mySignature(team.ctx, mem()))).toBe('ASSET_NOT_FOUND');
      expect(errorCodeOf(await mySignature(team.ctx, late.token))).toBe('ASSET_NOT_FOUND');
      team.ctx.clock.advance(SUBMIT_WINDOW);
      expect((await overview(team.ctx, mem())).myStatus).toBe('deemed');
      expect(errorCodeOf(await mySignature(team.ctx, mem()))).toBe('ASSET_NOT_FOUND');
    });

    test('returns only my own signature, to any member', async () => {
      dataOf(await confirm(team.ctx, mem()));

      expect(dataOf(await mySignature(team.ctx, mem())).userId).toBe(team.member.user.id);
      // 자산 관리자라도 이 주소로는 자기 것만 본다.
      expect(errorCodeOf(await mySignature(team.ctx, mgr()))).toBe('ASSET_NOT_FOUND');
      expect(
        errorCodeOf(await call(team.ctx, 'GET', `/assets/signature?userId=${team.member.user.id}`, { token: mgr() })),
      ).toBe('ASSET_NOT_FOUND');
    });

    test('needs a session and a team, and another team gets nothing of ours', async () => {
      dataOf(await confirm(team.ctx, mem()));
      const other = await createTeamWithAdmin(team.ctx, 'U0000EEEE', 'other_admin', '다른팀');
      dataOf(await call(team.ctx, 'POST', '/teams/mine/leave', { token: other.admin.token }));

      expect((await call(team.ctx, 'GET', '/assets/signature')).status).toBe(401);
      expect(errorCodeOf(await mySignature(team.ctx, other.admin.token))).toBe('NOT_IN_TEAM');
    });

    test('is about the latest collection unless another is named', async () => {
      dataOf(await confirm(team.ctx, mem()));
      dataOf(await confirm(team.ctx, mgr()));
      expect((await mySignature(team.ctx, mem())).status).toBe(200);

      dataOf(await sendCollection(team.ctx, mgr()));

      expect(errorCodeOf(await mySignature(team.ctx, mem()))).toBe('ASSET_NOT_FOUND');
    });
  });

  test.each(['add', 'edit', 'remove'] as const)(
    'while the collection is active, a confirmed member who does "%s" goes back to pending and loses the signature',
    async (kind) => {
      dataOf(await confirm(team.ctx, mem()));

      expect((await writes(mem())[kind]()).status).toBe(200);

      expect(await overview(team.ctx, mem())).toMatchObject({ myStatus: 'pending', confirmedAt: null, badge: true });
      expect(await signatureOf(team.member.user.id)).toBeNull();
      expect(
        countRows(team.ctx, 'collection_members', 'strokes IS NOT NULL OR content IS NOT NULL OR signed_at IS NOT NULL'),
      ).toBe(0);
      // 다시 서명하면 다시 확인된다.
      team.ctx.clock.advance(MINUTE);
      expect(dataOf(await confirm(team.ctx, mem()))).toMatchObject({
        myStatus: 'confirmed',
        confirmedAt: iso(START + HOUR + MINUTE),
      });
    },
  );

  test('a write that fails does not undo the confirmation', async () => {
    dataOf(await confirm(team.ctx, mem()));

    expect(errorCodeOf(await addItem(team.ctx, mem(), { category: '의자' }))).toBe('VALIDATION');
    expect(errorCodeOf(await addItem(team.ctx, mem(), { scope: 'shared' }))).toBe('FORBIDDEN');
    expect(errorCodeOf(await call(team.ctx, 'DELETE', '/assets/items/no-such-id', { token: mem() }))).toBe(
      'ASSET_NOT_FOUND',
    );

    expect((await overview(team.ctx, mem())).myStatus).toBe('confirmed');
    expect(await signatureOf(team.member.user.id)).not.toBeNull();
  });

  test('one member\'s edit only undoes their own confirmation', async () => {
    dataOf(await confirm(team.ctx, mem()));

    // 확인 전인 사람과 대상이 아닌 사람이 고쳐도 달라지는 것이 없다.
    const late = await signupAndJoin(team.ctx, 'U0000CCCC', 'late_one', team.code, mgr());
    expect((await addItem(team.ctx, mgr())).status).toBe(200);
    expect((await addItem(team.ctx, late.token)).status).toBe(200);

    expect(await statusesOf()).toEqual({ manager_1: 'pending', member_1: 'confirmed', late_one: null });
    expect(await signatureOf(team.member.user.id)).not.toBeNull();
  });

  test.each(['add', 'edit', 'remove'] as const)(
    'for the asset manager a shared asset is part of their list: "%s" undoes their confirmation',
    async (kind) => {
      const sharedId = dataOf(await addItem(team.ctx, mgr(), { scope: 'shared', assetCode: 'S-1' })).assets[0]?.id ?? '';
      dataOf(await confirm(team.ctx, mgr()));
      expect((await overview(team.ctx, mgr())).myStatus).toBe('confirmed');

      expect((await writes(mgr(), sharedId, 'shared')[kind]()).status).toBe(200);

      expect(await overview(team.ctx, mgr())).toMatchObject({ myStatus: 'pending', confirmedAt: null, badge: true });
      expect(await signatureOf(team.manager.user.id)).toBeNull();
      expect((await overview(team.ctx, mem())).myStatus).toBe('pending');
    },
  );

  test('before the deadline an edit asks for that signature again, even when everyone had confirmed', async () => {
    dataOf(await confirm(team.ctx, mem()));
    dataOf(await confirm(team.ctx, mgr()));
    expect((await overview(team.ctx, mem())).collection?.active).toBe(false);

    expect((await addItem(team.ctx, mem())).status).toBe(200);

    expect(await statusesOf()).toEqual({ manager_1: 'confirmed', member_1: 'pending' });
    expect(await overview(team.ctx, mem())).toMatchObject({
      collection: { active: true },
      myStatus: 'pending',
      confirmedAt: null,
      askedAgain: false,
      badge: true,
    });
    expect(await signatureOf(team.member.user.id)).toBeNull();
    expect(await signatureOf(team.manager.user.id)).not.toBeNull();
  });

  test('past the deadline an unconfirmed member is deemed confirmed, without any job running', async () => {
    team.ctx.clock.advance(SUBMIT_WINDOW - HOUR - MINUTE);
    expect(await overview(team.ctx, mem())).toMatchObject({ myStatus: 'pending', badge: true });

    team.ctx.clock.advance(MINUTE);

    expect(await overview(team.ctx, mem())).toMatchObject({
      collection: { active: false },
      myStatus: 'deemed',
      confirmedAt: null,
      badge: false,
    });
    expect(errorCodeOf(await confirm(team.ctx, mem()))).toBe('ASSET_SUBMIT_CLOSED');
    const view = await teamView(team.ctx, mgr());
    expect(view.members.map((m) => [m.status, m.confirmedAt])).toEqual([
      ['deemed', null],
      ['deemed', null],
    ]);
    expect([view.collection?.active, view.canSend, view.ledgerReady]).toEqual([false, true, true]);
    expect(await signatureOf(team.member.user.id)).toBeNull();
    // 저장된 것은 그대로다. 시각만으로 정해진다.
    expect(countRows(team.ctx, 'collection_members', 'signed_at IS NOT NULL')).toBe(0);
  });

  test('after the deadline editing changes nothing: confirmed stays confirmed, deemed stays deemed', async () => {
    dataOf(await confirm(team.ctx, mem()));
    team.ctx.clock.advance(SUBMIT_WINDOW);

    for (const write of Object.values(writes(mem()))) expect((await write()).status).toBe(200);
    expect((await addItem(team.ctx, mgr())).status).toBe(200);

    expect(await statusesOf()).toEqual({ manager_1: 'deemed', member_1: 'confirmed' });
    expect((await overview(team.ctx, mem())).confirmedAt).toBe(iso(START + HOUR));
    expect(await signatureOf(team.member.user.id)).toMatchObject({ signedAt: iso(START + HOUR) });
  });

  describe('when the role moves', () => {
    let third: SessionResult;
    /** 세 사람 모두가 대상인 취합. member_1만 확인해 둔다. */
    beforeEach(async () => {
      third = await signupAndJoin(team.ctx, 'U0000CCCC', 'member_2', team.code, mgr());
      dataOf(await addItem(team.ctx, mgr(), { scope: 'shared', assetCode: 'S-1' }));
      dataOf(await confirm(team.ctx, mem()));
      dataOf(await confirm(team.ctx, mgr()));
      dataOf(await sendCollection(team.ctx, mgr()));
      dataOf(await confirm(team.ctx, mem()));
    });
    const leave = (token: string, body?: unknown) => call(team.ctx, 'POST', '/teams/mine/leave', { token, body });

    test('both the new and the old manager go back to pending and lose their signatures', async () => {
      dataOf(await confirm(team.ctx, mgr()));

      await assignAssetManager(team.member.user.id);

      expect(await overview(team.ctx, mem())).toMatchObject({
        isManager: true,
        myStatus: 'pending',
        confirmedAt: null,
        badge: true,
      });
      expect(await overview(team.ctx, mgr())).toMatchObject({
        isManager: false,
        myStatus: 'pending',
        confirmedAt: null,
        badge: true,
      });
      expect(await statusesOf(mem())).toEqual({ member_1: 'pending', manager_1: 'pending', member_2: 'pending' });
      expect(errorCodeOf(await mySignature(team.ctx, mgr()))).toBe('ASSET_NOT_FOUND');
      expect(countRows(team.ctx, 'collection_members', 'strokes IS NOT NULL OR content IS NOT NULL')).toBe(0);
    });

    test('only the two whose lists changed are unconfirmed', async () => {
      dataOf(await confirm(team.ctx, mgr()));

      await assignAssetManager(third.user.id);

      expect(await statusesOf(third.token)).toEqual({ member_2: 'pending', manager_1: 'pending', member_1: 'confirmed' });
      expect(await signatureOf(team.member.user.id, third.token)).not.toBeNull();
    });

    test('a former manager never gets shared rows back from /assets/signature', async () => {
      dataOf(await confirm(team.ctx, mgr()));
      dataOf(await confirm(team.ctx, third.token));
      const signed = dataOf(await mySignature(team.ctx, mgr()));
      expect(signed.assets?.map((asset) => asset.ownerLabel)).toEqual(['공용']);

      // 기한이 지난 뒤라 역할이 옮겨 가도 서명은 남는다.
      team.ctx.clock.advance(SUBMIT_WINDOW);
      await assignAssetManager(team.member.user.id);

      expect(dataOf(await mySignature(team.ctx, mgr()))).toEqual({ ...signed, assets: [] });
      // 지금의 자산 관리자는 그 사람이 서명한 확인서를 그대로 본다.
      expect(await signatureOf(team.manager.user.id, mem())).toEqual(signed);
      // 역할을 돌려받으면 다시 보인다(떠 둔 것은 그대로다).
      dataOf(await call(team.ctx, 'POST', '/teams/mine/asset-manager', { token: mgr(), body: { userId: team.manager.user.id } }));
      expect(dataOf(await mySignature(team.ctx, mgr()))).toEqual(signed);
    });

    test('assigning the role to the person who already holds it changes nothing', async () => {
      dataOf(await confirm(team.ctx, mgr()));

      await assignAssetManager(team.manager.user.id);

      expect(await statusesOf()).toEqual({ manager_1: 'confirmed', member_1: 'confirmed', member_2: 'pending' });
      expect(await signatureOf(team.manager.user.id)).not.toBeNull();
    });

    test('a new manager who had not confirmed stays pending, and nobody else is touched', async () => {
      await assignAssetManager(third.user.id);

      expect(await statusesOf(third.token)).toEqual({ member_2: 'pending', manager_1: 'pending', member_1: 'confirmed' });
      expect(await signatureOf(team.member.user.id, third.token)).not.toBeNull();
    });

    test('before the deadline a role move undoes both signatures, even when everyone had confirmed', async () => {
      dataOf(await confirm(team.ctx, mgr()));
      dataOf(await confirm(team.ctx, third.token));

      await assignAssetManager(team.member.user.id);

      expect(await statusesOf(mem())).toEqual({ member_1: 'pending', manager_1: 'pending', member_2: 'confirmed' });
      expect(await signatureOf(team.member.user.id, mem())).toBeNull();
    });

    test('after the deadline a role move changes nothing', async () => {
      team.ctx.clock.advance(SUBMIT_WINDOW);

      await assignAssetManager(team.member.user.id);

      expect(await statusesOf(mem())).toEqual({ member_1: 'confirmed', manager_1: 'deemed', member_2: 'deemed' });
      expect(await signatureOf(team.member.user.id, mem())).not.toBeNull();
    });

    test('a leaving team admin hands the role to the successor, whose confirmation is undone', async () => {
      expect((await leave(mgr(), { successorId: team.member.user.id })).status).toBe(200);

      expect(await overview(team.ctx, mem())).toMatchObject({
        isManager: true,
        collection: { active: true },
        myStatus: 'pending',
        confirmedAt: null,
      });
      expect(await signatureOf(team.member.user.id, mem())).toBeNull();
      expect(await statusesOf(mem())).toEqual({ member_1: 'pending', member_2: 'pending' });
    });

    test('a leaving asset manager who is not the team admin hands the role to the admin, whose confirmation is undone', async () => {
      await assignAssetManager(third.user.id);
      dataOf(await confirm(team.ctx, mgr()));

      expect((await leave(third.token)).status).toBe(200);

      expect(await overview(team.ctx, mgr())).toMatchObject({ isManager: true, myStatus: 'pending', confirmedAt: null });
      expect(await signatureOf(team.manager.user.id)).toBeNull();
      expect(await statusesOf()).toEqual({ manager_1: 'pending', member_1: 'confirmed' });
    });
  });

  test('the collection carries on when the role moves', async () => {
    const third = await signupAndJoin(team.ctx, 'U0000CCCC', 'member_2', team.code, mgr());
    dataOf(await confirm(team.ctx, mem()));

    await assignAssetManager(third.user.id);

    expect(errorCodeOf(await call(team.ctx, 'GET', '/assets/admin/team', { token: mgr() }))).toBe('FORBIDDEN');
    expect(await statusesOf(third.token)).toEqual({ member_2: null, manager_1: 'pending', member_1: 'confirmed' });
    expect(await overview(team.ctx, third.token)).toMatchObject({ isManager: true, managerNickname: 'member_2' });
    expect((await overview(team.ctx, mem())).managerNickname).toBe('member_2');
  });
});

describe('GET /assets/admin/member', () => {
  beforeEach(async () => {
    dataOf(await addItem(team.ctx, mem(), { assetCode: 'B-1' }));
    dataOf(await addReissue(team.ctx, mem(), { serial: 'B-R' }));
    dataOf(await addItem(team.ctx, mgr(), { assetCode: 'A-1' }));
    dataOf(await addItem(team.ctx, mgr(), { scope: 'shared', assetCode: 'S-1' }));
  });

  test('shows a member\'s assets, and the signature only once they confirmed', async () => {
    const before = dataOf(await memberDetail(team.ctx, mgr(), team.member.user.id));
    expect(before).toEqual({
      member: {
        userId: team.member.user.id,
        nickname: 'member_1',
        name: team.member.user.name,
        character: team.member.user.character,
        status: null,
        confirmedAt: null,
        askedAgain: false,
        listChanged: false,
        assetCount: 2,
        sharedCount: 0,
      },
      assets: [
        expect.objectContaining({ assetCode: 'B-1', ownerId: team.member.user.id, reissue: false }),
        expect.objectContaining({ assetCode: '', reissue: true, serial: 'B-R', request: '스티커 훼손' }),
      ],
      signature: null,
    });
    expect(before.assets).toEqual((await mine(team.ctx, mem())).assets);

    dataOf(await sendCollection(team.ctx, mgr()));
    expect(dataOf(await memberDetail(team.ctx, mgr(), team.member.user.id))).toMatchObject({
      member: { status: 'pending' },
      signature: null,
    });
    dataOf(await confirm(team.ctx, mem()));

    expect(dataOf(await memberDetail(team.ctx, mgr(), team.member.user.id))).toMatchObject({
      member: { status: 'confirmed', confirmedAt: iso(START) },
      signature: { userId: team.member.user.id, signedAt: iso(START), strokes: STROKES.strokes, assets: before.assets },
    });
  });

  test('the asset manager\'s own detail includes the shared assets', async () => {
    const detail = dataOf(await memberDetail(team.ctx, mgr(), team.manager.user.id));

    expect(detail.member).toMatchObject({ nickname: 'manager_1', assetCount: 2, sharedCount: 1 });
    expect(detail.assets.map((asset) => [asset.assetCode, asset.ownerLabel])).toEqual([
      ['A-1', `manager_1 (${team.manager.user.name})`],
      ['S-1', '공용'],
    ]);
    expect(detail.assets).toEqual((await mine(team.ctx, mgr())).assets);
  });

  test('someone who is not a member of this team is not found; the userId is required', async () => {
    const outsider = await createTeamWithAdmin(team.ctx, 'U0000EEEE', 'other_admin', '다른팀');

    expect(errorCodeOf(await memberDetail(team.ctx, mgr(), 'no-such-user'))).toBe('ASSET_NOT_FOUND');
    expect(errorCodeOf(await memberDetail(team.ctx, mgr(), outsider.admin.user.id))).toBe('ASSET_NOT_FOUND');
    expect(errorCodeOf(await call(team.ctx, 'GET', '/assets/admin/member', { token: mgr() }))).toBe('VALIDATION');
  });
});

describe('leaving, deleting and dissolving', () => {
  let third: SessionResult;
  beforeEach(async () => {
    third = await signupAndJoin(team.ctx, 'U0000CCCC', 'member_2', team.code, mgr());
    dataOf(await addItem(team.ctx, mem()));
    dataOf(await addReissue(team.ctx, mem()));
    dataOf(await addItem(team.ctx, third.token));
    dataOf(await addItem(team.ctx, mgr(), { scope: 'shared', assetCode: 'S-1' }));
    dataOf(await sendCollection(team.ctx, mgr()));
    dataOf(await confirm(team.ctx, mem()));
  });

  test('a leaving member takes their assets with them but the signature stays; shared assets stay', async () => {
    dataOf(await call(team.ctx, 'POST', '/teams/mine/leave', { token: mem() }));

    expect(countRows(team.ctx, 'asset_items', `owner_user_id = '${team.member.user.id}'`)).toBe(0);
    expect(countRows(team.ctx, 'collection_members', `user_id = '${team.member.user.id}'`)).toBe(1);
    expect(countRows(team.ctx, 'asset_items')).toBe(2);
    expect(countRows(team.ctx, 'asset_items', 'owner_user_id IS NULL')).toBe(1);
    expect(await statusesOf()).toEqual({ manager_1: 'pending', member_2: 'pending' });
    expect(errorCodeOf(await memberDetail(team.ctx, mgr(), team.member.user.id))).toBe('ASSET_NOT_FOUND');
  });

  test('deleting an account takes the signature as well', async () => {
    const res = await call(team.ctx, 'POST', '/me/delete', { token: mem(), body: { currentPassword: PASSWORD } });

    expect(res.status).toBe(200);
    expect(countRows(team.ctx, 'asset_items')).toBe(2);
    expect(countRows(team.ctx, 'collection_members')).toBe(2);
  });

  test('when the asset manager leaves, the collection and shared assets carry on under the successor', async () => {
    dataOf(await call(team.ctx, 'POST', '/teams/mine/leave', { token: mgr(), body: { successorId: third.user.id } }));

    const view = await teamView(team.ctx, third.token);
    expect(view.members.map((m) => [m.nickname, m.status, m.assetCount, m.sharedCount])).toEqual([
      ['member_2', 'pending', 2, 1],
      ['member_1', 'confirmed', 2, 0],
    ]);
    expect(view.counts).toEqual({ assets: 4, reissues: 1 });
    expect((await overview(team.ctx, mem())).managerNickname).toBe('member_2');
    expect((await mine(team.ctx, third.token)).assets.map((asset) => asset.ownerLabel)).toContain('공용');
  });

  test('dissolving the team removes every asset row of that team and nothing of another team', async () => {
    const lone = await createAssetLoner();
    dataOf(await call(team.ctx, 'PUT', '/assets/options', { token: mgr(), body: { categories: ['a'], purposes: ['b'] } }));
    dataOf(await call(team.ctx, 'PUT', '/assets/admin/slack', { token: mgr(), body: { botToken: 'xoxb-asset-0001' } }));
    dataOf(await call(team.ctx, 'POST', '/teams/mine/leave', { token: mem() }));
    dataOf(await call(team.ctx, 'POST', '/teams/mine/leave', { token: third.token }));

    const res = await call(team.ctx, 'POST', '/teams/mine/leave', { token: mgr() });

    expect(res.status).toBe(200);
    const ours = `team_id = '${team.teamId}'`;
    for (const table of ['asset_items', 'collections', 'asset_options', 'asset_team_slack']) {
      expect([table, countRows(team.ctx, table, ours)]).toEqual([table, 0]);
    }
    expect(countRows(team.ctx, 'asset_items', `team_id = '${lone.teamId}'`)).toBe(1);
    expect(countRows(team.ctx, 'collections', `team_id = '${lone.teamId}'`)).toBe(1);
    expect(countRows(team.ctx, 'collection_members')).toBe(1);
  });

  /** 다른 팀: 자산 하나와 진행 중인 취합 하나 */
  async function createAssetLoner(): Promise<{ teamId: string }> {
    const other = await createTeamWithAdmin(team.ctx, 'U0000EEEE', 'other_admin', '다른팀');
    dataOf(await addItem(team.ctx, other.admin.token));
    dataOf(await sendCollection(team.ctx, other.admin.token));
    return { teamId: other.team.id };
  }
});
