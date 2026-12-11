import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { PARKING_LIMITS } from '@deeri/shared';
import { call, dataOf, errorCodeOf, PASSWORD, teamInvariantViolations } from './helpers/testApp.js';
import { createSpaceTeam, nowIso, tick } from './helpers/teamSpace.js';
import {
  approveOk,
  assignManager,
  claim,
  COUPONS,
  expireAccount,
  listRequests,
  mine,
  overview,
  pushAccount,
  release,
  releaseAccount,
  request,
  requestBody,
  snapshot,
  status,
  type ParkingTeam,
} from './helpers/parking.js';

let team: ParkingTeam;

beforeEach(async () => {
  team = await createSpaceTeam();
});
afterEach(async () => {
  expect(teamInvariantViolations(team.ctx.db)).toEqual([]);
  await team.ctx.app.close();
});

const NONE = { account: 'none', managerNickname: 'admin_1', store: '', parkingLot: '', coupons: [], fetchedAt: null };
const countRows = (table: string): number =>
  Number(team.ctx.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()?.['n']);

describe('parking: access', () => {
  test('every route needs a login and a team', async () => {
    const routes: [method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, body?: unknown][] = [
      ['GET', '/parking/overview'],
      ['GET', '/parking/status'],
      ['PUT', '/parking/account', snapshot()],
      ['POST', '/parking/account/expire'],
      ['DELETE', '/parking/account'],
      ['POST', '/parking/requests', requestBody()],
      ['GET', '/parking/requests/mine'],
      ['POST', '/parking/requests/cancel', { id: 'x' }],
      ['GET', '/parking/requests?state=pending'],
      ['GET', '/parking/requests/item?id=x'],
      ['POST', '/parking/requests/claim', { id: 'x' }],
      ['POST', '/parking/requests/release', { id: 'x' }],
      ['POST', '/parking/requests/revoke/claim', { id: 'x' }],
      ['POST', '/parking/requests/revoke/release', { id: 'x' }],
      ['POST', '/parking/requests/revoke', { id: 'x' }],
      ['POST', '/parking/requests/approve', { id: 'x', appliedCarNumber: '12가3456' }],
      ['POST', '/parking/requests/reject', { id: 'x', reason: '사유' }],
    ];
    for (const [method, url, body] of routes) {
      const anonymous = await call(team.ctx, method, url, body === undefined ? {} : { body });
      const loner = await call(team.ctx, method, url, {
        token: team.loner.token,
        ...(body === undefined ? {} : { body }),
      });
      expect([method, url, anonymous.status]).toEqual([method, url, 401]);
      expect([method, url, errorCodeOf(loner)]).toEqual([method, url, 'NOT_IN_TEAM']);
    }
  });

  test('account and decision routes are for the parking manager only, with a Korean message', async () => {
    dataOf(await pushAccount(team, team.admin.token));
    const pending = await request(team, team.member.token);
    const { token } = team.member;

    const refused = [
      await pushAccount(team, token),
      await expireAccount(team, token),
      await releaseAccount(team, token),
      await listRequests(team, token, 'pending'),
      await claim(team, token, pending.id),
      await release(team, token, pending.id),
      await call(team.ctx, 'POST', '/parking/requests/approve', { token, body: { id: pending.id, appliedCarNumber: '1234' } }),
      await call(team.ctx, 'POST', '/parking/requests/reject', { token, body: { id: pending.id, reason: '사유' } }),
    ];

    for (const res of refused) {
      expect(res.status).toBe(403);
      expect(res.body.error).toEqual({ code: 'FORBIDDEN', message: '주차 관리자만 할 수 있습니다.' });
    }
    expect((await status(team, token)).account).toBe('verified');
  });

  test('the role, not the team admin, decides: an assigned member manages and the admin no longer does', async () => {
    dataOf(await assignManager(team, team.member.user.id));

    expect((await pushAccount(team, team.member.token)).status).toBe(200);
    expect(errorCodeOf(await pushAccount(team, team.admin.token))).toBe('FORBIDDEN');
    expect(errorCodeOf(await listRequests(team, team.admin.token, 'pending'))).toBe('FORBIDDEN');
  });
});

describe('parking: account state', () => {
  test('starts as none with an empty snapshot, visible to every member', async () => {
    expect(await status(team, team.admin.token)).toEqual(NONE);
    expect(await status(team, team.member.token)).toEqual(NONE);
  });

  test('pushing verifies and stores the snapshot with the server clock; pushing again replaces it', async () => {
    const pushedAt = nowIso(team);
    const first = dataOf(await pushAccount(team, team.admin.token));

    expect(first).toEqual({
      account: 'verified',
      managerNickname: 'admin_1',
      store: '픽셀타워 3층',
      parkingLot: '픽셀타워 주차장',
      coupons: COUPONS,
      fetchedAt: pushedAt,
    });
    expect(await status(team, team.member.token)).toEqual(first);

    tick(team);
    const second = dataOf(await pushAccount(team, team.admin.token, snapshot({ store: '', coupons: [] })));
    expect(second).toMatchObject({ account: 'verified', store: '', coupons: [], fetchedAt: nowIso(team) });
    expect(countRows('parking_accounts')).toBe(1);
  });

  test('expiring keeps the snapshot; pushing again verifies; releasing clears everything', async () => {
    const verified = dataOf(await pushAccount(team, team.admin.token));

    const expired = dataOf(await expireAccount(team, team.admin.token));
    expect(expired).toEqual({ ...verified, account: 'expired' });
    expect((await overview(team, team.member.token)).account).toBe('expired');

    expect(dataOf(await pushAccount(team, team.admin.token)).account).toBe('verified');

    expect(dataOf(await releaseAccount(team, team.admin.token))).toEqual(NONE);
    expect(await status(team, team.member.token)).toEqual(NONE);
    expect(countRows('parking_accounts')).toBe(0);
  });

  test('expiring or releasing an account that was never verified stays none', async () => {
    expect(dataOf(await expireAccount(team, team.admin.token))).toEqual(NONE);
    expect(dataOf(await releaseAccount(team, team.admin.token))).toEqual(NONE);
  });

  test('the pushed snapshot is validated by the shared schema', async () => {
    const L = PARKING_LIMITS;
    const coupon = COUPONS[0];
    const bad = [
      {},
      snapshot({ store: 'a'.repeat(L.placeNameMax + 1) }),
      snapshot({ parkingLot: 42 }),
      snapshot({ coupons: 'none' }),
      snapshot({ coupons: [{ ...coupon, key: '' }] }),
      snapshot({ coupons: [{ ...coupon, name: 'a'.repeat(L.couponNameMax + 1) }] }),
      snapshot({ coupons: [{ ...coupon, remaining: -1 }] }),
      snapshot({ coupons: [{ ...coupon, usedToday: 1.5 }] }),
      snapshot({ coupons: Array.from({ length: L.couponsMax + 1 }, (_, i) => ({ ...coupon, key: `k${i}` })) }),
    ];
    for (const body of bad) {
      expect([body, errorCodeOf(await pushAccount(team, team.admin.token, body))]).toEqual([body, 'VALIDATION']);
    }
    expect(await status(team, team.admin.token)).toEqual(NONE);
  });

  test('teams do not see each other\'s account', async () => {
    dataOf(await pushAccount(team, team.admin.token));

    expect(await status(team, team.outsider.token)).toEqual({ ...NONE, managerNickname: 'outsider_1' });
    dataOf(await releaseAccount(team, team.outsider.token));
    expect((await status(team, team.admin.token)).account).toBe('verified');
  });
});

describe('parking: when the manager changes', () => {
  test('assigning someone else resets the account to none and keeps pending requests', async () => {
    dataOf(await pushAccount(team, team.admin.token));
    const pending = await request(team, team.third.token);

    dataOf(await assignManager(team, team.member.user.id));

    expect(await status(team, team.third.token)).toEqual({ ...NONE, managerNickname: 'member_1' });
    expect(await overview(team, team.member.token)).toEqual({
      isManager: true,
      managerNickname: 'member_1',
      account: 'none',
      pendingCount: 1,
      unseenCount: 0,
    });
    expect((await overview(team, team.admin.token)).isManager).toBe(false);
    expect(dataOf(await listRequests(team, team.member.token, 'pending')).items.map((item) => item.id)).toEqual([
      pending.id,
    ]);
    // 새 관리자는 다시 인증하지 않아도 남아 있던 신청을 처리할 수 있다.
    expect((await approveOk(team, team.member.token, pending.id)).decidedBy?.nickname).toBe('member_1');
  });

  test('assigning the current manager again changes nothing', async () => {
    dataOf(await pushAccount(team, team.admin.token));

    dataOf(await assignManager(team, team.admin.user.id));

    expect((await status(team, team.admin.token)).account).toBe('verified');
  });

  test('transferring the team admin does not touch the manager or the account', async () => {
    dataOf(await pushAccount(team, team.admin.token));

    dataOf(
      await call(team.ctx, 'POST', '/teams/mine/transfer', { token: team.admin.token, body: { userId: team.member.user.id } }),
    );

    expect(await status(team, team.admin.token)).toMatchObject({ account: 'verified', managerNickname: 'admin_1' });
    expect((await overview(team, team.admin.token)).isManager).toBe(true);
  });

  test('when the manager (a member) leaves, the role goes to the admin and the account resets', async () => {
    dataOf(await assignManager(team, team.member.user.id));
    dataOf(await pushAccount(team, team.member.token));

    dataOf(await call(team.ctx, 'POST', '/teams/mine/leave', { token: team.member.token }));

    expect(await status(team, team.admin.token)).toEqual(NONE);
    expect((await overview(team, team.admin.token)).isManager).toBe(true);
  });

  test('when an admin who is also the manager leaves, the successor gets the role and the account resets', async () => {
    dataOf(await pushAccount(team, team.admin.token));

    dataOf(
      await call(team.ctx, 'POST', '/teams/mine/leave', {
        token: team.admin.token,
        body: { successorId: team.third.user.id },
      }),
    );

    expect(await status(team, team.third.token)).toEqual({ ...NONE, managerNickname: 'member_2' });
  });

  test('when the admin leaves but someone else is the manager, the account stays', async () => {
    dataOf(await assignManager(team, team.member.user.id));
    dataOf(await pushAccount(team, team.member.token));

    dataOf(
      await call(team.ctx, 'POST', '/teams/mine/leave', {
        token: team.admin.token,
        body: { successorId: team.third.user.id },
      }),
    );

    expect(await status(team, team.third.token)).toMatchObject({ account: 'verified', managerNickname: 'member_1' });
  });
});

describe('parking: when people and teams go away', () => {
  test('a member who leaves loses their requests; requests they decided stay without a decider', async () => {
    dataOf(await assignManager(team, team.member.user.id));
    dataOf(await pushAccount(team, team.member.token));
    const ofThird = await request(team, team.third.token);
    await request(team, team.member.token);
    const ofMemberDone = await request(team, team.member.token);
    await approveOk(team, team.member.token, ofThird.id);
    await approveOk(team, team.member.token, ofMemberDone.id);

    dataOf(await call(team.ctx, 'POST', '/teams/mine/leave', { token: team.member.token }));

    expect(countRows('parking_requests')).toBe(1);
    const left = dataOf(await mine(team, team.third.token)).items;
    expect(left.map((item) => [item.id, item.state, item.decidedBy])).toEqual([[ofThird.id, 'approved', null]]);
    expect(dataOf(await listRequests(team, team.admin.token, 'done')).total).toBe(1);
    expect(dataOf(await listRequests(team, team.admin.token, 'pending')).total).toBe(0);
  });

  test('deleting an account removes that person\'s requests the same way', async () => {
    dataOf(await pushAccount(team, team.admin.token));
    await request(team, team.member.token);
    const kept = await request(team, team.third.token);

    const res = await call(team.ctx, 'POST', '/me/delete', { token: team.member.token, body: { currentPassword: PASSWORD } });

    expect(res.status).toBe(200);
    expect(dataOf(await listRequests(team, team.admin.token, 'pending')).items.map((item) => item.id)).toEqual([kept.id]);
  });

  test('deleting the team removes its account and requests, and nobody else\'s', async () => {
    dataOf(await pushAccount(team, team.admin.token));
    dataOf(await pushAccount(team, team.outsider.token));
    await request(team, team.member.token);
    const own = await request(team, team.outsider.token);
    await approveOk(team, team.outsider.token, own.id);

    dataOf(await call(team.ctx, 'POST', '/teams/mine/leave', { token: team.outsider.token }));

    expect(team.ctx.db.prepare('SELECT team_id FROM parking_accounts').all()).toEqual([{ team_id: team.teamId }]);
    expect(team.ctx.db.prepare('SELECT team_id FROM parking_requests').all()).toEqual([{ team_id: team.teamId }]);
  });
});
