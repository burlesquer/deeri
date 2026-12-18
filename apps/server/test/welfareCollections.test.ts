import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import type {
  CollectionDetailDto,
  CollectionListDto,
  WelfareCaptureDto,
  WelfareCaptureImageDto,
  WelfareCollectionMemberDto,
  WelfareCollectPlanDto,
  WelfareCollectStatusDto,
  WelfareLedgerDto,
  WelfareLedgerStatusDto,
  WelfareOverviewDto,
} from '@deeri/shared';
import {
  captureMessage,
  captureToSignMessage,
  welfareCollectionMessages,
} from '../src/features/welfare/messages.js';
import {
  call,
  createTeamWithAdmin,
  dataOf,
  errorCodeOf,
  signupAndJoin,
  solidPng,
  teamInvariantViolations,
} from './helpers/testApp.js';
import {
  balanceSince,
  countRows,
  createWelfareTeam,
  DAY,
  flush,
  HOUR,
  kst,
  reportFailure,
  reportVerified,
  setPrevBalance,
  uploadCapture,
  verifyCard,
  type WelfareTeam,
} from './helpers/welfare.js';

const MONTH = '2026-05';
/** 5월이 끝난 다음 날 */
const START = kst(2026, 6, 2, 10, 0);
const WINDOW = 60 * HOUR;
const STROKES = [[{ x: 0.2, y: 0.5 }, { x: 0.8, y: 0.5 }]];
const PNG_A = solidPng(120, 80);
const PNG_B = solidPng(100, 60);
const ADMIN = '/welfare/admin/collections';

let team: WelfareTeam;
beforeEach(async () => {
  team = await createWelfareTeam(START);
});
afterEach(async () => {
  expect(teamInvariantViolations(team.ctx.db)).toEqual([]);
  await team.ctx.app.close();
});

const iso = (epochMs: number) => new Date(epochMs).toISOString();
const now = () => team.ctx.clock.now();
const mgr = () => team.manager.token;
const mem = () => team.member.token;
const dms = () => team.ctx.sender.notifications;
const clearDms = () => {
  team.ctx.sender.notifications.length = 0;
};

const request = (body: object = {}, token = mgr()) =>
  call<WelfareLedgerStatusDto>(team.ctx, 'POST', ADMIN, { token, body: { month: MONTH, ...body } });
const changeDeadline = (id: string, deadline: number, token = mgr()) =>
  call<WelfareLedgerStatusDto>(team.ctx, 'PUT', `${ADMIN}/${id}/deadline`, { token, body: { deadline: iso(deadline) } });
const recall = (id: string, token = mgr()) =>
  call<WelfareLedgerStatusDto>(team.ctx, 'POST', `${ADMIN}/${id}/recall`, { token });
const list = async (token = mgr()) => dataOf(await call<CollectionListDto>(team.ctx, 'GET', ADMIN, { token })).collections;
const detail = (id: string, token = mgr()) => call<CollectionDetailDto>(team.ctx, 'GET', `${ADMIN}/${id}`, { token });
const started = async (body: object = {}): Promise<string> => {
  const id = dataOf(await request(body)).collection?.id;
  if (!id) throw new Error('no collection');
  return id;
};

const capture = async (token = mem(), month = MONTH) =>
  dataOf(await call<WelfareCaptureDto>(team.ctx, 'GET', `/welfare/captures?month=${month}`, { token }));
const image = async (token = mem()) =>
  dataOf(await call<WelfareCaptureImageDto>(team.ctx, 'GET', `/welfare/captures/image?month=${MONTH}`, { token }));
const sign = (token = mem()) =>
  call<WelfareCaptureDto>(team.ctx, 'POST', `/welfare/captures/sign?month=${MONTH}`, { token, body: { strokes: STROKES } });
const overview = async (token = mem()) =>
  dataOf(await call<WelfareOverviewDto>(team.ctx, 'GET', '/welfare/overview', { token }));
const ledgerStatus = async (month = MONTH) =>
  dataOf(await call<WelfareLedgerStatusDto>(team.ctx, 'GET', `/welfare/admin/ledger/status?month=${month}`, { token: mgr() }));
const ledger = (month = MONTH) =>
  call<WelfareLedgerDto>(team.ctx, 'GET', `/welfare/admin/ledger?month=${month}`, { token: mgr() });
const send = (token = mem(), png = PNG_A) => uploadCapture(team.ctx, token, MONTH, png);
const fileOf = (userId: string) => join(team.ctx.capturesDir, team.teamId, userId, `${MONTH}.png`);
/** 예전 방식으로 서명한 캡처: 서명이 그림에 새겨져 있고 획은 없다. */
const markLegacySigned = (userId: string, at: number) =>
  team.ctx.db.prepare('UPDATE welfare_captures SET signed_at = ? WHERE user_id = ?').run(at, userId);

describe('before the manager asks for signatures', () => {
  test('a capture can be seen but not signed, and raises no badge', async () => {
    dataOf(await send());

    expect(await capture()).toMatchObject({ collection: null, managerNickname: 'manager_1', capture: { signedAt: null } });
    expect((await capture()).capture?.status).not.toBe('unsigned');
    expect(await overview()).toMatchObject({ badges: { capture: false }, captureMonth: null });

    const res = await sign();

    expect(res.status).toBe(409);
    expect(errorCodeOf(res)).toBe('WELFARE_CAPTURE_SIGN_CLOSED');
    expect(await image()).toMatchObject({ strokes: null, signedAt: null });
  });

  test('the ledger of a finished month waits for a collection', async () => {
    const status = await ledgerStatus();

    expect(status).toMatchObject({ month: MONTH, ready: false, collection: null, activeMonth: null, excludedNicknames: [] });
    expect(status.members.map(({ nickname, hasCapture, signStatus, blocking }) => [nickname, hasCapture, signStatus, blocking])).toEqual([
      ['manager_1', false, null, false],
      ['member_1', false, null, false],
    ]);
    expect(errorCodeOf(await ledger())).toBe('WELFARE_LEDGER_NOT_READY');
  });

  test('the status tells who has no capture and why', async () => {
    dataOf(await send(mgr()));
    const collectedAt = iso(now());
    team.ctx.clock.advance(3 * DAY);
    for (let i = 0; i < 3; i += 1) dataOf(await reportFailure(team.ctx, mem()));

    expect((await ledgerStatus()).members).toMatchObject([
      { nickname: 'manager_1', hasCapture: true, accountStatus: 'verified' },
      { nickname: 'member_1', hasCapture: false, accountStatus: 'blocked', lastCollectedAt: collectedAt },
    ]);
  });
});

describe('asking for signatures', () => {
  test('only those with a capture are asked, for 60 hours; the ledger has only them once it ends', async () => {
    dataOf(await send());

    const res = await request();
    await flush();

    const requestedAt = now();
    expect(res.status).toBe(200);
    expect(dataOf(res)).toMatchObject({
      month: MONTH,
      ready: false,
      activeMonth: MONTH,
      collection: {
        scope: MONTH,
        requestedAt: iso(requestedAt),
        deadline: iso(requestedAt + WINDOW),
        state: 'active',
        open: true,
        total: 1,
        signed: 0,
      },
      members: [
        { nickname: 'manager_1', capture: 'none', hasCapture: false, signStatus: null, blocking: false },
        { nickname: 'member_1', capture: 'unsigned', hasCapture: true, signStatus: 'pending', blocking: true },
      ],
    });
    team.ctx.clock.advance(WINDOW);
    expect(dataOf(await ledger())).toMatchObject({ includedCount: 1, excludedNicknames: [] });
    expect(dms()).toEqual([{ slackId: 'U0000BBBB', text: welfareCollectionMessages(MONTH, true).requested(requestedAt + WINDOW) }]);
  });

  test('someone without a capture cannot be chosen until it arrives; then they join the same collection', async () => {
    expect(errorCodeOf(await request())).toBe('VALIDATION');
    dataOf(await send());
    const id = await started();
    const add = () => request({ userIds: [team.manager.user.id], replaces: id });
    expect(errorCodeOf(await add())).toBe('VALIDATION');

    dataOf(await send(mgr()));
    expect(await capture(mgr())).toMatchObject({ collection: null });
    expect(dataOf(await add()).collection).toMatchObject({ id, total: 2, signed: 0 });
    dataOf(await sign(mgr()));
  });

  test('only someone in the ledger is asked: no balance or no card means not asked', async () => {
    const pending = await signupAndJoin(team.ctx, 'U0000CCCC', 'pending_1', team.code, mgr());
    await verifyCard(team.ctx, pending.token, '7777');
    dataOf(await send());
    dataOf(await send(mgr()));
    dataOf(await send(pending.token));
    await signupAndJoin(team.ctx, 'U0000DDDD', 'unverified_1', team.code, mgr());
    clearDms();

    const status = dataOf(await request());
    await flush();

    expect(status.collection).toMatchObject({ total: 2 });
    expect(status.excludedNicknames).toEqual(['pending_1']);
    expect(dms().map(({ slackId }) => slackId)).toEqual(['U0000AAAA', 'U0000BBBB']);

    // 6월에 처음 기입한 잔액은 5월에는 없던 것이다.
    await setPrevBalance(team.ctx, mgr(), pending.user.id, 0);
    expect(await ledgerStatus()).toMatchObject({ members: { length: 2 }, excludedNicknames: ['pending_1'] });
    expect((await ledgerStatus('2026-06')).members).toHaveLength(3);

    // 요청 뒤에 장부에 들어온 사람은 이 취합의 대상은 아니다.
    balanceSince(team.ctx, pending.user.id, MONTH);
    expect((await ledgerStatus()).members[2]).toMatchObject({ nickname: 'pending_1', signStatus: null, blocking: false });
    expect(await capture(pending.token)).toMatchObject({ collection: null });
  });

  test('changing the amount later does not take anyone out of earlier months', async () => {
    dataOf(await send());
    dataOf(await send(mgr()));
    await setPrevBalance(team.ctx, mgr(), team.member.user.id, 1_000);
    expect(dataOf(await request()).collection).toMatchObject({ total: 2 });
  });

  test('someone already asked stays in that collection even when their balance began later', async () => {
    dataOf(await send());
    dataOf(await send(mgr()));
    dataOf(await request());
    balanceSince(team.ctx, team.member.user.id, '2026-06');

    expect(await ledgerStatus()).toMatchObject({ collection: { total: 2 }, members: { length: 2 }, excludedNicknames: [] });
    expect(await ledgerStatus('2026-04')).toMatchObject({ members: { length: 1 }, excludedNicknames: ['member_1'] });
  });

  test('with nobody in the ledger there is nobody to ask, and nothing to download', async () => {
    team.ctx.db.prepare('DELETE FROM welfare_prev_balances').run();

    expect(errorCodeOf(await request())).toBe('VALIDATION');
    expect(await ledgerStatus()).toMatchObject({ ready: false, members: [], excludedNicknames: ['manager_1', 'member_1'] });
    expect(errorCodeOf(await ledger())).toBe('WELFARE_LEDGER_NOT_READY');
  });

  test('only one month is collected at a time, but asking again inside the open one is fine', async () => {
    dataOf(await send());
    dataOf(await uploadCapture(team.ctx, mem(), '2026-04', PNG_A));
    const id = await started({ month: '2026-04' });

    const blocked = await request();
    expect(errorCodeOf(blocked)).toBe('COLLECTION_ACTIVE');
    expect(blocked.body.error?.message).toContain('4월 취합이 진행 중');
    expect(await ledgerStatus()).toMatchObject({ collection: null, activeMonth: '2026-04' });
    expect(dataOf(await request({ month: '2026-04', replaces: id }))).toMatchObject({ collection: { id } });

    team.ctx.clock.advance(WINDOW);
    expect(await ledgerStatus()).toMatchObject({ activeMonth: null });
    expect(errorCodeOf(await request())).toBeNull();
  });

  test('only a finished month within the kept range can be asked for', async () => {
    for (const month of ['2026-06', '2026-07', '2024-12', '2026-13']) {
      expect([month, errorCodeOf(await request({ month }))]).toEqual([month, 'VALIDATION']);
    }
    dataOf(await uploadCapture(team.ctx, mem(), '2026-04', PNG_A));
    expect(errorCodeOf(await request({ month: '2026-04' }))).toBeNull();
    expect(await ledgerStatus('2026-06')).toMatchObject({ ready: false });
    expect(errorCodeOf(await ledger('2026-06'))).toBe('WELFARE_LEDGER_NOT_READY');
  });

  describe('with a capture signed the old way, drawn into the image', () => {
    const plan = async () =>
      dataOf(await call<WelfareCollectPlanDto>(team.ctx, 'GET', '/welfare/collect/plan', { token: mem() })).captureMonths;
    let signedAt: number;
    beforeEach(async () => {
      dataOf(await send());
      signedAt = now();
      markLegacySigned(team.member.user.id, signedAt);
      team.ctx.clock.advance(HOUR);
    });

    test('it stays signed and is not replaced until signatures are asked for', async () => {
      dataOf(await send(mem(), PNG_B));

      expect(await plan()).toEqual([]);
      expect(await image()).toMatchObject({ width: 120, status: 'signed', signedAt: iso(signedAt) });
    });

    test('a request asks again, and the PC fetches the original before it can be signed', async () => {
      const status = dataOf(await request());
      await flush();

      expect(status.collection).toMatchObject({ total: 1, signed: 0 });
      expect(status.members[1]).toMatchObject({ capture: 'none', hasCapture: false, signStatus: 'pending', signedAt: null });
      expect(dms().map(({ slackId }) => slackId)).toEqual(['U0000BBBB']);
      expect(await overview()).toMatchObject({ badges: { capture: true }, captureMonth: MONTH });
      expect(await capture()).toMatchObject({ capture: null, collection: { signStatus: 'pending' } });
      expect(errorCodeOf(await sign())).toBe('WELFARE_CAPTURE_NOT_FOUND');
      expect(await plan()).toEqual([MONTH]);
      const { deadline } = status.collection ?? { deadline: '' };
      clearDms();

      dataOf(await send(mem(), PNG_B));
      await flush();

      expect(dms()).toEqual([{ slackId: 'U0000BBBB', text: captureToSignMessage(MONTH, Date.parse(deadline)) }]);
      expect(await plan()).toEqual([]);
      expect(await image()).toMatchObject({ width: 100, status: 'unsigned', strokes: null, signedAt: null });
      dataOf(await sign());
      expect(readFileSync(fileOf(team.member.user.id)).equals(PNG_B)).toBe(true);
    });

    test('an older month is fetched again too', async () => {
      team.ctx.clock.advance(29 * DAY);
      await started();

      expect(await plan()).toContain(MONTH);
    });

    test('without an original by the deadline it counts as not signed', async () => {
      const id = await started();
      team.ctx.clock.advance(WINDOW);
      expect(await capture()).toMatchObject({ capture: { status: 'deemed', signedAt: null } });
      expect(await plan()).toEqual([]);

      expect(errorCodeOf(await changeDeadline(id, now() + DAY))).toBe('COLLECTION_CLOSED');
      dataOf(await recall(await started()));
      // 기한이 지난 취합으로 돌아왔다: 거기에는 서명하지 않았다.
      expect(await capture()).toMatchObject({ capture: { status: 'deemed' } });
    });
  });

  test('asking again while one is going on must name it; it stays one collection and everyone signs anew', async () => {
    dataOf(await send());
    const first = await started();
    dataOf(await sign());

    expect(errorCodeOf(await request())).toBe('COLLECTION_ACTIVE');
    const second = await started({ replaces: first });

    expect(second).toBe(first);
    expect(await capture()).toMatchObject({ capture: { status: 'unsigned', signedAt: null }, collection: { id: second } });
    expect((await list()).map(({ id, state, signed }) => [id, state, signed])).toEqual([[first, 'active', 0]]);
  });

  test('months are separate: asking for April does not touch May', async () => {
    dataOf(await send());
    dataOf(await uploadCapture(team.ctx, mem(), '2026-04', PNG_A));
    const may = await started();
    team.ctx.clock.advance(WINDOW);
    const april = await started({ month: '2026-04' });

    expect((await list()).map(({ id, scope, state }) => [id, scope, state])).toEqual([
      [april, '2026-04', 'active'],
      [may, MONTH, 'ended'],
    ]);
  });
});

describe('signing', () => {
  let id: string;
  beforeEach(async () => {
    dataOf(await send());
    dataOf(await send(mgr()));
    id = await started();
    team.ctx.clock.advance(HOUR);
    clearDms();
  });

  test('the manager can choose one person; the others keep theirs', async () => {
    dataOf(await sign());
    dataOf(await sign(mgr()));
    team.ctx.clock.advance(HOUR);

    const status = dataOf(await request({ userIds: [team.member.user.id], replaces: id }));
    await flush();

    expect(status.collection?.id).toBe(id);
    expect(status.members.map(({ nickname, signStatus, askedAgain }) => [nickname, signStatus, askedAgain])).toEqual([
      ['manager_1', 'signed', false],
      ['member_1', 'pending', true],
    ]);
    expect(dms().map(({ slackId, text }) => [slackId, text.split('\n')[0]])).toEqual([
      ['U0000BBBB', '복리후생비 5월 취합을 다시 요청했습니다. 새로 서명해 주세요.'],
    ]);
    expect(await image(mgr())).toMatchObject({ status: 'signed', strokes: STROKES });
    expect(await capture()).toMatchObject({ capture: { status: 'unsigned' }, collection: { signStatus: 'pending', askedAgain: true } });
    dataOf(await sign());
    expect(await ledgerStatus()).toMatchObject({ collection: { state: 'ended', signed: 2 } });
    expect((await list()).map(({ signed }) => signed)).toEqual([2]);
  });

  test('after the deadline a new collection is only for the chosen', async () => {
    team.ctx.clock.advance(61 * HOUR);
    const status = dataOf(await request({ userIds: [team.member.user.id] }));
    await flush();

    expect(status.collection?.id).not.toBe(id);
    expect(status.members.map(({ signStatus }) => signStatus)).toEqual([null, 'pending']);
    expect(dms().map(({ slackId, text }) => [slackId, text.split('\n')[0]])).toEqual([['U0000BBBB', '복리후생비 5월 취합 요청이 왔습니다.']]);
    dataOf(await sign());
  });

  test('keeps the strokes next to the untouched image', async () => {
    expect(await overview()).toMatchObject({ badges: { capture: true }, captureMonth: MONTH });

    const res = await sign();

    const signedAt = iso(now());
    expect(dataOf(res)).toMatchObject({ capture: { status: 'signed', signedAt }, collection: { id, signStatus: 'signed' } });
    expect(await image()).toMatchObject({ status: 'signed', signedAt, strokes: STROKES, base64: PNG_A.toString('base64') });
    expect(readFileSync(fileOf(team.member.user.id)).equals(PNG_A)).toBe(true);
    expect(await overview()).toMatchObject({ badges: { capture: false }, captureMonth: null });
    expect(errorCodeOf(await sign())).toBe('WELFARE_CAPTURE_SIGNED');
  });

  test('the ledger opens when everyone has signed, even before the deadline', async () => {
    dataOf(await sign());
    expect(errorCodeOf(await ledger())).toBe('WELFARE_LEDGER_NOT_READY');
    dataOf(await sign(mgr()));

    expect(await ledgerStatus()).toMatchObject({ ready: true, collection: { state: 'ended', signed: 2 } });
    expect(dataOf(await ledger())).toMatchObject({ includedCount: 2 });
  });

  test('after the deadline signing is closed, the badge clears and the ledger opens', async () => {
    team.ctx.clock.advance(WINDOW);

    expect(await capture()).toMatchObject({ capture: { status: 'deemed' }, collection: { signStatus: 'deemed', state: 'ended' } });
    expect(errorCodeOf(await sign())).toBe('WELFARE_CAPTURE_SIGN_CLOSED');
    expect(await overview()).toMatchObject({ badges: { capture: false } });
    expect(await ledgerStatus()).toMatchObject({ ready: true });
  });

  test('a signed image is not replaced; an unsigned one is', async () => {
    dataOf(await sign());

    dataOf(await send(mem(), PNG_B));
    dataOf(await send(mgr(), PNG_B));

    expect(await image()).toMatchObject({ width: 120, status: 'signed', strokes: STROKES });
    expect(await image(mgr())).toMatchObject({ width: 100 });
  });

  test('collect status shows the sign state of last month', async () => {
    dataOf(await sign());

    const status = dataOf(
      await call<WelfareCollectStatusDto>(team.ctx, 'GET', '/welfare/admin/collect-status', { token: mgr() }),
    );

    expect(status).toMatchObject({ captureMonth: MONTH, collection: { id } });
    expect(status.members.map((m) => [m.nickname, m.lastMonthCapture, m.signStatus])).toEqual([
      ['manager_1', 'unsigned', 'pending'],
      ['member_1', 'signed', 'signed'],
    ]);
  });
});

describe('a capture that arrives late', () => {
  const alarm = () =>
    call(team.ctx, 'PUT', '/welfare/alarms', { token: mem(), body: { briefing: false, newItems: false, capture: true } });

  test('during a collection: the person is told to sign, whatever their alarm setting', async () => {
    // 서명을 요청받은 뒤 카드를 바꿔 캡처가 없어졌다.
    dataOf(await send());
    await started();
    const deadline = now() + WINDOW;
    dataOf(await reportVerified(team.ctx, mem(), '9999'));
    expect(await capture()).toMatchObject({ capture: null, collection: { signStatus: 'pending' } });
    expect(await overview()).toMatchObject({ badges: { capture: true }, captureMonth: MONTH });
    expect(errorCodeOf(await sign())).toBe('WELFARE_CAPTURE_NOT_FOUND');
    await flush();
    clearDms();
    team.ctx.clock.advance(HOUR);

    dataOf(await send());
    dataOf(await send(mem(), PNG_B));
    await flush();

    expect(dms()).toEqual([{ slackId: 'U0000BBBB', text: captureToSignMessage(MONTH, deadline) }]);
    dataOf(await sign());
  });

  test('someone whose capture never came back is not signed automatically', async () => {
    dataOf(await send());
    dataOf(await send(mgr()));
    const id = await started();
    dataOf(await reportVerified(team.ctx, mem(), '9999'));
    team.ctx.clock.advance(WINDOW);

    expect(await ledgerStatus()).toMatchObject({ collection: { state: 'ended', total: 1, signed: 0 } });
    expect(dataOf(await detail(id)).members).toMatchObject([{ nickname: 'manager_1', status: 'deemed' }]);
    expect(await capture()).toMatchObject({ capture: null, collection: null });
  });

  test('before a request: only with the capture alarm on, and it does not ask for a signature yet', async () => {
    dataOf(await alarm());
    dataOf(await send());
    dataOf(await send(mgr()));
    await flush();

    expect(dms()).toEqual([{ slackId: 'U0000BBBB', text: captureMessage(MONTH) }]);
  });
});

describe('the manager looks at a collected capture', () => {
  const look = (id: string, userId = team.member.user.id, token = mgr()) =>
    call<WelfareCollectionMemberDto>(team.ctx, 'GET', `${ADMIN}/${id}/members/${userId}`, { token });
  let id: string;
  beforeEach(async () => {
    dataOf(await send());
    dataOf(await send(mgr()));
    id = await started();
  });

  test('only once it is signed or the deadline passed, with the strokes, also after a newer collection', async () => {
    expect(dataOf(await look(id))).toMatchObject({ member: { status: 'pending' }, capture: null });
    dataOf(await sign());
    const signed = { mime: 'image/png', base64: PNG_A.toString('base64'), width: 120, height: 80, strokes: STROKES };
    expect(dataOf(await look(id))).toMatchObject({ collection: { id }, member: { nickname: 'member_1', status: 'signed' }, capture: signed });

    team.ctx.clock.advance(WINDOW);
    const second = await started();
    expect(dataOf(await look(id)).capture).toEqual(signed);
    expect(dataOf(await look(second)).capture).toBeNull();
    // 자동 서명은 본인이 서명한 것이 아니므로 캡처만 있다.
    const deemed = async () => dataOf(await look(id, team.manager.user.id));
    expect(await deemed()).toMatchObject({ member: { status: 'deemed' }, capture: { mime: 'image/png', strokes: null } });
    // 기한 뒤에 새로 받은 캡처는 그때의 것이 아니다.
    team.ctx.db.prepare('UPDATE welfare_captures SET created_at = ? WHERE user_id = ?').run(team.ctx.clock.now(), team.manager.user.id);
    expect((await deemed()).capture).toBeNull();
  });

  test('a request from a screen that did not know of the signature leaves it', async () => {
    dataOf(await sign());
    await started({ replaces: id, userIds: [team.member.user.id], resign: [] });
    expect(dataOf(await look(id)).member.status).toBe('signed');
  });

  test('asking again takes it away', async () => {
    dataOf(await sign());
    await started({ replaces: id, userIds: [team.member.user.id] });
    expect(dataOf(await look(id)).capture).toBeNull();
  });

  test('a signature is never laid over a capture made after it', async () => {
    dataOf(await sign());
    team.ctx.clock.advance(WINDOW);
    dataOf(await reportVerified(team.ctx, mem(), '9999'));
    expect(dataOf(await look(id))).toMatchObject({ member: { status: 'signed' }, capture: null });
    dataOf(await send(mem(), PNG_B));
    expect(dataOf(await look(id)).capture).toBeNull();
  });

  test('a signature drawn into the image comes without strokes', async () => {
    dataOf(await sign());
    markLegacySigned(team.member.user.id, now());
    team.ctx.db.prepare('UPDATE collection_members SET strokes = NULL').run();
    expect(dataOf(await look(id)).capture).toMatchObject({ width: 120, strokes: null });
  });

  test('not by others, and not for someone who was not asked', async () => {
    dataOf(await sign());
    expect(errorCodeOf(await look(id, team.member.user.id, mem()))).toBe('FORBIDDEN');
    expect((await look(id, 'nobody')).status).toBe(404);
    const other = await createTeamWithAdmin(team.ctx, 'U0000EEEE', 'other_1', '다른팀');
    await verifyCard(team.ctx, other.admin.token, '4444');
    expect(errorCodeOf(await look(id, team.member.user.id, other.admin.token))).toBe('COLLECTION_NOT_FOUND');
  });
});

describe('managing a collection', () => {
  let id: string;
  beforeEach(async () => {
    dataOf(await send());
    dataOf(await send(mgr()));
    id = await started();
    dataOf(await sign());
    await flush();
    clearDms();
  });

  test('a new deadline keeps signatures and tells only those who have not signed', async () => {
    const deadline = now() + 10 * DAY;

    expect(dataOf(await changeDeadline(id, deadline))).toMatchObject({ collection: { id, deadline: iso(deadline), signed: 1 } });
    await flush();

    expect(dms()).toEqual([{ slackId: 'U0000AAAA', text: welfareCollectionMessages(MONTH, true).deadlineChanged(deadline) }]);
  });

  test('a passed deadline cannot be extended', async () => {
    team.ctx.clock.advance(WINDOW);
    expect(errorCodeOf(await sign(mgr()))).toBe('WELFARE_CAPTURE_SIGN_CLOSED');
    expect(errorCodeOf(await changeDeadline(id, now() + DAY))).toBe('COLLECTION_CLOSED');
  });

  test('recalling erases its signatures; the images stay and it is as if it was never asked', async () => {
    expect(dataOf(await recall(id))).toMatchObject({ collection: null, activeMonth: null, ready: false });
    await flush();

    expect(dms().map(({ text }) => text)).toEqual(Array(2).fill(welfareCollectionMessages(MONTH, true).recalled()));
    expect(await image()).toMatchObject({ strokes: null, signedAt: null });
    expect(await list()).toMatchObject([{ id, state: 'recalled' }]);
    expect(errorCodeOf(await recall(id))).toBe('COLLECTION_CLOSED');
  });

  test('the detail lists who signed, but never the images', async () => {
    const res = await detail(id);

    expect(dataOf(res)).toMatchObject({
      collection: { id, scope: MONTH },
      members: [
        { nickname: 'manager_1', status: 'pending', signedAt: null, left: false },
        { nickname: 'member_1', status: 'signed', signedAt: iso(now()), left: false },
      ],
    });
    expect(JSON.stringify(res.body)).not.toMatch(/strokes|base64/);
  });

  test('someone who leaves keeps their place once signed, without the strokes; unsigned they drop out', async () => {
    dataOf(await call(team.ctx, 'POST', '/teams/mine/leave', { token: mem() }));

    expect(dataOf(await detail(id)).members).toMatchObject([{ nickname: 'manager_1' }, { nickname: 'member_1', status: 'signed', left: true }]);
    expect(countRows(team.ctx, 'collection_members', 'strokes IS NOT NULL')).toBe(0);

    const other = await signupAndJoin(team.ctx, 'U0000CCCC', 'third_1', team.code, mgr());
    await verifyCard(team.ctx, other.token, '7777');
    await setPrevBalance(team.ctx, mgr(), other.user.id, 0);
    balanceSince(team.ctx, other.user.id);
    dataOf(await send(other.token));
    const second = await started({ replaces: id });
    expect(dataOf(await detail(second)).members).toHaveLength(3);
    dataOf(await call(team.ctx, 'POST', '/teams/mine/leave', { token: other.token }));
    expect(dataOf(await detail(second)).members).toHaveLength(2);
  });

  test('removing the card drops someone who has not signed and keeps a signature already given', async () => {
    dataOf(await call(team.ctx, 'DELETE', '/welfare/account', { token: mem() }));
    expect(dataOf(await detail(id)).members.map(({ nickname }) => nickname)).toEqual(['manager_1', 'member_1']);

    dataOf(await reportVerified(team.ctx, mem(), '5678'));
    await setPrevBalance(team.ctx, mgr(), team.member.user.id, 0);
    balanceSince(team.ctx, team.member.user.id);
    dataOf(await send());
    const second = await started({ replaces: id });
    dataOf(await call(team.ctx, 'DELETE', '/welfare/account', { token: mem() }));
    expect(dataOf(await detail(second)).members.map(({ nickname }) => nickname)).toEqual(['manager_1']);
  });

  test('switching to another card takes the old captures away, so the signature has to be given again', async () => {
    dataOf(await reportVerified(team.ctx, mem(), '9999'));

    expect(await capture()).toMatchObject({ capture: null, collection: { id, signStatus: 'pending', signed: 0 } });
    dataOf(await send(mem(), PNG_B));
    expect(await image()).toMatchObject({ width: 100, status: 'unsigned' });
  });

  test('when months fall out of the kept range their collections go too', async () => {
    team.ctx.clock.advance(600 * DAY);

    team.ctx.welfare.jobs.purge();

    expect(countRows(team.ctx, 'collections')).toBe(0);
    expect(countRows(team.ctx, 'collection_members')).toBe(0);
  });
});

describe('who may manage it', () => {
  test('a plain member is refused and another team sees nothing', async () => {
    dataOf(await send(mgr()));
    const id = await started();
    for (const result of [
      await request({}, mem()),
      await call(team.ctx, 'GET', ADMIN, { token: mem() }),
      await detail(id, mem()),
      await changeDeadline(id, now() + DAY, mem()),
      await recall(id, mem()),
    ]) {
      expect(errorCodeOf(result)).toBe('FORBIDDEN');
    }

    const other = await createTeamWithAdmin(team.ctx, 'U0000EEEE', 'other_1', '다른팀');
    await verifyCard(team.ctx, other.admin.token, '4444');
    const stranger = other.admin.token;

    expect(await list(stranger)).toEqual([]);
    for (const result of [await detail(id, stranger), await changeDeadline(id, now() + DAY, stranger), await recall(id, stranger)]) {
      expect(errorCodeOf(result)).toBe('COLLECTION_NOT_FOUND');
    }
    expect(await list()).toMatchObject([{ id, state: 'active' }]);
  });
});
