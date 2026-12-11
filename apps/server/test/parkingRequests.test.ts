import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { PARKING_LIMITS } from '@deeri/shared';
import { dataOf, errorCodeOf, realNameFor, teamInvariantViolations } from './helpers/testApp.js';
import { createSpaceTeam, nowIso, tick } from './helpers/teamSpace.js';
import {
  approve,
  approveOk,
  assignManager,
  cancel,
  claim,
  createRequest,
  expireAccount,
  item,
  listRequests,
  mine,
  overview,
  pushAccount,
  reject,
  releaseAccount,
  request,
  requestBody,
  snapshot,
  type ParkingTeam,
} from './helpers/parking.js';

let team: ParkingTeam;

beforeEach(async () => {
  team = await createSpaceTeam();
  dataOf(await pushAccount(team, team.admin.token));
  tick(team);
});
afterEach(async () => {
  expect(teamInvariantViolations(team.ctx.db)).toEqual([]);
  await team.ctx.app.close();
});

const idsOf = (items: { id: string }[]): string[] => items.map((item) => item.id);
/** 그 사람 이름으로 신청을 n개 내고, 낸 순서대로 id를 돌려준다. */
async function requestMany(token: string, n: number): Promise<string[]> {
  const ids: string[] = [];
  for (let i = 0; i < n; i += 1) ids.push((await request(team, token, { reason: `사유 ${i}` })).id);
  return ids;
}

describe('parking requests: creating', () => {
  test('a member applies: the coupon name and the memo are fixed on the request', async () => {
    const createdAt = nowIso(team);

    const res = await createRequest(team, team.member.token, requestBody({ carNumber: '  12가 3456 ' }));

    expect(res.status).toBe(200);
    expect(dataOf(res)).toEqual({
      id: expect.any(String),
      requester: { id: team.member.user.id, nickname: 'member_1', name: realNameFor('member_1') },
      carNumber: '12가 3456',
      couponKey: 'c-1h',
      couponName: '1시간 무료',
      count: 1,
      department: 'ABC',
      userName: '박성준',
      company: '신도리코',
      reason: '미팅',
      memo: 'ABC / 박성준 - 신도리코 / 미팅',
      state: 'pending',
      rejectReason: null,
      appliedCarNumber: null,
      createdAt,
      decidedAt: null,
      decidedBy: null,
      seen: true,
      applying: false,
      revoking: false,
      revokedAt: null,
      revokedBy: null,
    });
  });

  test('empty memo parts drop out together with their separators', async () => {
    const onlyCompany = await request(team, team.member.token, { department: '', userName: ' ', reason: '' });
    const nothing = await request(team, team.member.token, { department: '', userName: '', company: '', reason: '' });

    expect([onlyCompany.memo, nothing.memo]).toEqual(['신도리코', '']);
  });

  test('the request keeps the coupon name even after the snapshot changes', async () => {
    const created = await request(team, team.member.token);

    dataOf(await pushAccount(team, team.admin.token, snapshot({ coupons: [] })));

    expect(dataOf(await mine(team, team.member.token)).items[0]).toMatchObject({ id: created.id, couponName: '1시간 무료' });
  });

  test('the parking manager may apply too', async () => {
    const own = await request(team, team.admin.token);

    expect(own.requester.id).toBe(team.admin.user.id);
    expect((await overview(team, team.admin.token)).pendingCount).toBe(1);
  });

  test('input is validated by the shared schema', async () => {
    const L = PARKING_LIMITS;
    const bad = [
      {},
      requestBody({ carNumber: '' }),
      requestBody({ carNumber: '12가 345' }),
      requestBody({ carNumber: '3456가' }),
      requestBody({ carNumber: `${'1'.repeat(L.carNumberMax - 3)}3456` }),
      requestBody({ couponKey: '' }),
      requestBody({ couponKey: 7 }),
      requestBody({ count: 0 }),
      requestBody({ count: 1.5 }),
      requestBody({ count: L.countMax + 1 }),
      requestBody({ count: undefined }),
      requestBody({ department: 'a'.repeat(L.departmentMax + 1) }),
      requestBody({ userName: 'a'.repeat(L.userNameMax + 1) }),
      requestBody({ company: 'a'.repeat(L.companyMax + 1) }),
      requestBody({ reason: 'a'.repeat(L.reasonMax + 1) }),
      requestBody({ reason: undefined }),
    ];
    for (const body of bad) {
      expect([body, errorCodeOf(await createRequest(team, team.member.token, body))]).toEqual([body, 'VALIDATION']);
    }
    const tooLong = await createRequest(team, team.member.token, requestBody({ carNumber: '12가 345' }));
    expect(tooLong.body.error?.message).toBe('차량번호는 숫자 4자리로 끝나야 합니다.');
    expect(dataOf(await mine(team, team.member.token)).total).toBe(0);
  });

  test('applying needs a verified account: expired and none are refused with 409', async () => {
    dataOf(await expireAccount(team, team.admin.token));
    const expired = await createRequest(team, team.member.token);
    dataOf(await releaseAccount(team, team.admin.token));
    const none = await createRequest(team, team.member.token);

    expect([expired.status, errorCodeOf(expired)]).toEqual([409, 'PARKING_NOT_VERIFIED']);
    expect([none.status, errorCodeOf(none)]).toEqual([409, 'PARKING_NOT_VERIFIED']);
    expect(errorCodeOf(await createRequest(team, team.outsider.token))).toBe('PARKING_NOT_VERIFIED');
  });

  test('the coupon must be in the current snapshot', async () => {
    const unknown = await createRequest(team, team.member.token, requestBody({ couponKey: 'c-gone' }));

    expect([unknown.status, errorCodeOf(unknown)]).toEqual([409, 'PARKING_COUPON_UNKNOWN']);
    dataOf(await pushAccount(team, team.admin.token, snapshot({ coupons: [] })));
    expect(errorCodeOf(await createRequest(team, team.member.token))).toBe('PARKING_COUPON_UNKNOWN');
  });

  test('the count is stored, up to the limit, and may not exceed a known remaining amount', async () => {
    const max = PARKING_LIMITS.countMax;
    expect((await request(team, team.member.token, { count: max })).count).toBe(max);
    // 남은 수량을 모르는(null) 할인권은 막지 않는다.
    expect((await request(team, team.member.token, { couponKey: 'c-day', count: max })).count).toBe(max);

    const few = [{ key: 'c-1h', name: '1시간 무료', remaining: 2, usedToday: 0 }];
    dataOf(await pushAccount(team, team.admin.token, snapshot({ coupons: few })));
    const over = await createRequest(team, team.member.token, requestBody({ count: 3 }));

    expect(over.status).toBe(400);
    expect(over.body.error).toEqual({ code: 'VALIDATION', message: '남은 할인권보다 많이 신청할 수 없습니다.' });
    expect(dataOf(await createRequest(team, team.member.token, requestBody({ count: 2 }))).count).toBe(2);
  });

  test('a person may hold only so many pending requests; a decision or a cancel frees a slot', async () => {
    const max = PARKING_LIMITS.pendingPerUserMax;
    const ids = await requestMany(team.member.token, max);

    const over = await createRequest(team, team.member.token);
    expect([over.status, errorCodeOf(over)]).toEqual([409, 'PARKING_REQUEST_LIMIT']);
    // 한도는 사람마다 따로다.
    expect((await createRequest(team, team.third.token)).status).toBe(200);

    await approveOk(team, team.admin.token, ids[0] ?? '');
    expect((await createRequest(team, team.member.token)).status).toBe(200);
    expect(errorCodeOf(await createRequest(team, team.member.token))).toBe('PARKING_REQUEST_LIMIT');
    dataOf(await cancel(team, team.member.token, ids[1]));
    expect((await createRequest(team, team.member.token)).status).toBe(200);
  });
});

describe('parking requests: cancelling', () => {
  test('the requester cancels a pending request and it is gone', async () => {
    const created = await request(team, team.member.token);

    expect(dataOf(await cancel(team, team.member.token, created.id))).toEqual({ ok: true });

    expect(dataOf(await mine(team, team.member.token)).total).toBe(0);
    expect(dataOf(await listRequests(team, team.admin.token, 'pending')).total).toBe(0);
  });

  test('someone else\'s, a decided, an unknown or another team\'s request is PARKING_REQUEST_NOT_FOUND', async () => {
    const ofMember = await request(team, team.member.token);
    const decided = await request(team, team.third.token);
    await approveOk(team, team.admin.token, decided.id);

    const attempts = [
      await cancel(team, team.third.token, ofMember.id),
      await cancel(team, team.admin.token, ofMember.id),
      await cancel(team, team.outsider.token, ofMember.id),
      await cancel(team, team.third.token, decided.id),
      await cancel(team, team.member.token, 'no-such-request'),
    ];

    for (const res of attempts) expect([res.status, errorCodeOf(res)]).toEqual([404, 'PARKING_REQUEST_NOT_FOUND']);
    expect(errorCodeOf(await cancel(team, team.member.token, ''))).toBe('VALIDATION');
    expect(dataOf(await listRequests(team, team.admin.token, 'pending')).total).toBe(1);
  });
});

describe('parking requests: deciding', () => {
  test('approving records the applied car number, who and when, and marks it unseen', async () => {
    const created = await request(team, team.member.token);
    dataOf(await claim(team, team.admin.token, created.id));
    const decidedAt = nowIso(team);

    const res = await approve(team, team.admin.token, created.id, ' 12가3456 ');

    expect(dataOf(res)).toEqual({
      ...created,
      state: 'approved',
      appliedCarNumber: '12가3456',
      rejectReason: null,
      decidedAt,
      decidedBy: { id: team.admin.user.id, nickname: 'admin_1', name: realNameFor('admin_1') },
      seen: false,
    });
  });

  test('rejecting records the reason', async () => {
    const created = await request(team, team.member.token);

    const res = await reject(team, team.admin.token, created.id, '할인권이 모자랍니다');

    expect(dataOf(res)).toMatchObject({
      state: 'rejected',
      rejectReason: '할인권이 모자랍니다',
      appliedCarNumber: null,
      decidedBy: { nickname: 'admin_1' },
      seen: false,
    });
  });

  test('a decided request is closed for both decisions', async () => {
    const created = await request(team, team.member.token);
    await approveOk(team, team.admin.token, created.id);

    const again = await approve(team, team.admin.token, created.id);
    const flip = await reject(team, team.admin.token, created.id);

    expect([again.status, errorCodeOf(again)]).toEqual([409, 'PARKING_REQUEST_CLOSED']);
    expect([flip.status, errorCodeOf(flip)]).toEqual([409, 'PARKING_REQUEST_CLOSED']);
    expect(dataOf(await mine(team, team.member.token)).items[0]).toMatchObject({ state: 'approved', rejectReason: null });
  });

  test('unknown requests and other teams\' requests are PARKING_REQUEST_NOT_FOUND', async () => {
    const created = await request(team, team.member.token);

    const results = [
      await approve(team, team.outsider.token, created.id),
      await reject(team, team.outsider.token, created.id),
      await approve(team, team.admin.token, 'no-such-request'),
      await reject(team, team.admin.token, 'no-such-request'),
    ];

    for (const res of results) expect([res.status, errorCodeOf(res)]).toEqual([404, 'PARKING_REQUEST_NOT_FOUND']);
    expect(dataOf(await listRequests(team, team.admin.token, 'pending')).total).toBe(1);
    expect(dataOf(await listRequests(team, team.outsider.token, 'pending')).total).toBe(0);
  });

  test('decisions are validated: an applied car number and a reason are required', async () => {
    const created = await request(team, team.member.token);
    const L = PARKING_LIMITS;

    expect(errorCodeOf(await approve(team, team.admin.token, created.id, ''))).toBe('VALIDATION');
    expect(errorCodeOf(await approve(team, team.admin.token, created.id, '1'.repeat(L.carNumberMax + 1)))).toBe('VALIDATION');
    expect(errorCodeOf(await reject(team, team.admin.token, created.id, 'a'.repeat(L.rejectReasonMax + 1)))).toBe('VALIDATION');
    const blank = await reject(team, team.admin.token, created.id, '   ');
    expect(blank.body.error).toEqual({ code: 'VALIDATION', message: '반려 사유를 적어 주세요.' });
    expect(errorCodeOf(await approve(team, team.admin.token, '', '1234'))).toBe('VALIDATION');
  });

  test('the manager decides without a verified account, and may decide their own request', async () => {
    const own = await request(team, team.admin.token);
    dataOf(await releaseAccount(team, team.admin.token));

    const decided = await approveOk(team, team.admin.token, own.id);

    expect(decided).toMatchObject({ state: 'approved', seen: false });
    expect((await overview(team, team.admin.token)).unseenCount).toBe(1);
  });
});

describe('parking requests: looking one up', () => {
  test('the manager reads a request of their team in any state, without marking it seen', async () => {
    const pending = await request(team, team.member.token);
    const done = await request(team, team.third.token);
    const approved = await approveOk(team, team.admin.token, done.id);

    expect(dataOf(await item(team, team.admin.token, pending.id))).toEqual(pending);
    expect(dataOf(await item(team, team.admin.token, done.id))).toEqual(approved);
    expect((await overview(team, team.third.token)).unseenCount).toBe(1);
  });

  test('another team\'s or an unknown request is PARKING_REQUEST_NOT_FOUND', async () => {
    const created = await request(team, team.member.token);

    const results = [
      await item(team, team.outsider.token, created.id),
      await item(team, team.admin.token, 'no-such-request'),
    ];

    for (const res of results) expect([res.status, errorCodeOf(res)]).toEqual([404, 'PARKING_REQUEST_NOT_FOUND']);
    expect(errorCodeOf(await item(team, team.admin.token, ''))).toBe('VALIDATION');
  });

  test('only the parking manager may look one up, even the requester may not', async () => {
    const created = await request(team, team.member.token);

    const res = await item(team, team.member.token, created.id);

    expect(res.status).toBe(403);
    expect(res.body.error).toEqual({ code: 'FORBIDDEN', message: '주차 관리자만 할 수 있습니다.' });
  });
});

describe('parking requests: lists', () => {
  test('the manager sees pending oldest first and done newest decision first', async () => {
    const [a = '', b = '', c = ''] = await requestMany(team.member.token, 3);
    const d = (await request(team, team.third.token)).id;

    expect(idsOf(dataOf(await listRequests(team, team.admin.token, 'pending')).items)).toEqual([a, b, c, d]);

    await approveOk(team, team.admin.token, c);
    dataOf(await reject(team, team.admin.token, a));
    tick(team);

    expect(idsOf(dataOf(await listRequests(team, team.admin.token, 'pending')).items)).toEqual([b, d]);
    const done = dataOf(await listRequests(team, team.admin.token, 'done'));
    expect(done.items.map((item) => [item.id, item.state])).toEqual([
      [a, 'rejected'],
      [c, 'approved'],
    ]);
  });

  test('lists are paged and an out-of-range page clamps to the last one', async () => {
    const size = PARKING_LIMITS.pageSize;
    const ids = await requestMany(team.member.token, size + 2);

    const first = dataOf(await listRequests(team, team.admin.token, 'pending'));
    const last = dataOf(await listRequests(team, team.admin.token, 'pending', 99));
    const myFirst = dataOf(await mine(team, team.member.token, 1));
    const myLast = dataOf(await mine(team, team.member.token, 99));
    const empty = dataOf(await listRequests(team, team.admin.token, 'done', 5));

    expect(first).toMatchObject({ total: size + 2, page: 1, pageSize: size, pageCount: 2 });
    expect(idsOf(first.items)).toEqual(ids.slice(0, size));
    expect(last).toMatchObject({ total: size + 2, page: 2, pageCount: 2 });
    expect(idsOf(last.items)).toEqual(ids.slice(size));
    // 내 신청은 새것부터다.
    expect(idsOf(myFirst.items)).toEqual([...ids].reverse().slice(0, size));
    expect(myLast).toMatchObject({ page: 2, pageCount: 2 });
    expect(idsOf(myLast.items)).toEqual([...ids].reverse().slice(size));
    expect(empty).toEqual({ items: [], total: 0, page: 1, pageSize: size, pageCount: 1 });
  });

  test('list queries are validated', async () => {
    expect(errorCodeOf(await listRequests(team, team.admin.token, 'all'))).toBe('VALIDATION');
    expect(errorCodeOf(await listRequests(team, team.admin.token, 'pending', 0))).toBe('VALIDATION');
    expect(errorCodeOf(await mine(team, team.member.token, 'x'))).toBe('VALIDATION');
  });

  test('my list holds only my requests', async () => {
    const own = await request(team, team.member.token);
    await request(team, team.third.token);

    expect(idsOf(dataOf(await mine(team, team.member.token)).items)).toEqual([own.id]);
    expect(dataOf(await mine(team, team.admin.token)).total).toBe(0);
  });
});

describe('parking requests: seen and overview', () => {
  test('a decision shows as unseen once; opening a page of my list marks the requests on that page seen', async () => {
    const size = PARKING_LIMITS.pageSize;
    const ids = await requestMany(team.member.token, size + 1);
    // 가장 오래된 것(둘째 쪽)과 가장 새것(첫 쪽)을 처리한다.
    await approveOk(team, team.admin.token, ids[0] ?? '');
    dataOf(await reject(team, team.admin.token, ids[size] ?? ''));
    expect((await overview(team, team.member.token)).unseenCount).toBe(2);

    const opened = dataOf(await mine(team, team.member.token));

    // 돌려준 쪽은 보기 전 값이라 새로 처리된 것을 가려낼 수 있다.
    expect(opened.items.map((item) => item.seen)).toEqual([false, ...Array.from({ length: size - 1 }, () => true)]);
    // 아직 열지 않은 쪽에 있는 것은 그대로 안 본 것이다.
    expect((await overview(team, team.member.token)).unseenCount).toBe(1);
    expect(dataOf(await mine(team, team.member.token, 2)).items.map((item) => item.seen)).toEqual([false]);
    expect((await overview(team, team.member.token)).unseenCount).toBe(0);
    expect(dataOf(await mine(team, team.member.token, 2)).items.map((item) => item.seen)).toEqual([true]);
    expect(dataOf(await mine(team, team.member.token)).items.every((item) => item.seen)).toBe(true);
  });

  test('the manager\'s list and other people\'s lists do not mark anything seen', async () => {
    const created = await request(team, team.member.token);
    await approveOk(team, team.admin.token, created.id);

    dataOf(await listRequests(team, team.admin.token, 'done'));
    dataOf(await mine(team, team.admin.token));
    dataOf(await mine(team, team.third.token));

    expect((await overview(team, team.member.token)).unseenCount).toBe(1);
  });

  test('overview: the pending count is the team\'s for the manager and 0 for everyone else', async () => {
    await requestMany(team.member.token, 2);
    const ofThird = await request(team, team.third.token);
    await approveOk(team, team.admin.token, ofThird.id);

    expect(await overview(team, team.admin.token)).toEqual({
      isManager: true,
      managerNickname: 'admin_1',
      account: 'verified',
      pendingCount: 2,
      unseenCount: 0,
    });
    expect(await overview(team, team.member.token)).toEqual({
      isManager: false,
      managerNickname: 'admin_1',
      account: 'verified',
      pendingCount: 0,
      unseenCount: 0,
    });
    expect(await overview(team, team.third.token)).toMatchObject({ pendingCount: 0, unseenCount: 1 });
    expect(await overview(team, team.outsider.token)).toEqual({
      isManager: true,
      managerNickname: 'outsider_1',
      account: 'none',
      pendingCount: 0,
      unseenCount: 0,
    });
  });

  test('a new manager takes over the pending count', async () => {
    await requestMany(team.member.token, 2);

    dataOf(await assignManager(team, team.third.user.id));

    expect((await overview(team, team.third.token)).pendingCount).toBe(2);
    expect((await overview(team, team.admin.token)).pendingCount).toBe(0);
  });
});
