import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { call, dataOf, errorCodeOf, teamInvariantViolations } from './helpers/testApp.js';
import { createSpaceTeam, tick } from './helpers/teamSpace.js';
import {
  approve,
  approveOk,
  assignManager,
  cancel,
  claim,
  item,
  listRequests,
  mine,
  overview,
  pushAccount,
  reject,
  release,
  request,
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

const claimRow = (id: string) =>
  team.ctx.db.prepare('SELECT applying_since, applying_by_user_id FROM parking_requests WHERE id = ?').get(id);

describe('parking requests: claiming before applying', () => {
  test('the manager claims a pending request: it shows as applying everywhere and still counts as pending', async () => {
    const created = await request(team, team.member.token);
    const claimedAt = team.ctx.clock.now();

    const res = await claim(team, team.admin.token, created.id);

    expect(res.status).toBe(200);
    expect(dataOf(res)).toEqual({ ...created, applying: true });
    expect(claimRow(created.id)).toEqual({ applying_since: claimedAt, applying_by_user_id: team.admin.user.id });
    expect(dataOf(await item(team, team.admin.token, created.id)).applying).toBe(true);
    expect(dataOf(await listRequests(team, team.admin.token, 'pending')).items.map((i) => i.applying)).toEqual([true]);
    expect(dataOf(await mine(team, team.member.token)).items.map((i) => [i.state, i.applying])).toEqual([
      ['pending', true],
    ]);
    expect((await overview(team, team.admin.token)).pendingCount).toBe(1);
  });

  test('a second claim is refused, also for the one who holds it', async () => {
    const created = await request(team, team.member.token);
    dataOf(await claim(team, team.admin.token, created.id));

    const again = await claim(team, team.admin.token, created.id);

    expect([again.status, errorCodeOf(again)]).toEqual([409, 'PARKING_REQUEST_APPLYING']);
    expect(again.body.error?.message).toBe('주차 관리자가 할인권을 적용하고 있는 신청입니다.');
  });

  test('of two claims sent at once exactly one wins', async () => {
    const created = await request(team, team.member.token);

    const results = await Promise.all([
      claim(team, team.admin.token, created.id),
      claim(team, team.admin.token, created.id),
    ]);

    expect(results.map((res) => res.status).sort()).toEqual([200, 409]);
    expect(results.map(errorCodeOf).filter((code) => code !== null)).toEqual(['PARKING_REQUEST_APPLYING']);
  });

  test('unknown, other-team and decided requests cannot be claimed; the body is validated', async () => {
    const created = await request(team, team.member.token);
    const decided = await request(team, team.third.token);
    await approveOk(team, team.admin.token, decided.id);

    expect(errorCodeOf(await claim(team, team.admin.token, 'no-such-request'))).toBe('PARKING_REQUEST_NOT_FOUND');
    expect(errorCodeOf(await claim(team, team.outsider.token, created.id))).toBe('PARKING_REQUEST_NOT_FOUND');
    const closed = await claim(team, team.admin.token, decided.id);
    expect([closed.status, errorCodeOf(closed)]).toEqual([409, 'PARKING_REQUEST_CLOSED']);
    expect(errorCodeOf(await claim(team, team.admin.token, ''))).toBe('VALIDATION');
    expect(errorCodeOf(await claim(team, team.member.token, created.id))).toBe('FORBIDDEN');
    expect(claimRow(created.id)).toEqual({ applying_since: null, applying_by_user_id: null });
  });

  test('while applying, the requester cannot cancel and the manager cannot reject', async () => {
    const created = await request(team, team.member.token);
    dataOf(await claim(team, team.admin.token, created.id));

    const cancelled = await cancel(team, team.member.token, created.id);
    const rejected = await reject(team, team.admin.token, created.id);

    expect([cancelled.status, errorCodeOf(cancelled)]).toEqual([409, 'PARKING_REQUEST_APPLYING']);
    expect([rejected.status, errorCodeOf(rejected)]).toEqual([409, 'PARKING_REQUEST_APPLYING']);
    // 남의 신청은 적용 중이어도 여전히 없는 것으로 보인다.
    expect(errorCodeOf(await cancel(team, team.third.token, created.id))).toBe('PARKING_REQUEST_NOT_FOUND');
    expect(dataOf(await item(team, team.admin.token, created.id))).toMatchObject({ state: 'pending', applying: true });
  });

  test('releasing clears the claim: the request can be cancelled, rejected or claimed again', async () => {
    const toCancel = await request(team, team.member.token);
    const toReject = await request(team, team.member.token);
    const toReclaim = await request(team, team.member.token);
    for (const { id } of [toCancel, toReject, toReclaim]) dataOf(await claim(team, team.admin.token, id));

    const released = dataOf(await release(team, team.admin.token, toCancel.id));
    dataOf(await release(team, team.admin.token, toReject.id));
    dataOf(await release(team, team.admin.token, toReclaim.id));

    expect(released).toEqual(toCancel);
    expect(claimRow(toCancel.id)).toEqual({ applying_since: null, applying_by_user_id: null });
    expect(dataOf(await cancel(team, team.member.token, toCancel.id))).toEqual({ ok: true });
    expect(dataOf(await reject(team, team.admin.token, toReject.id)).state).toBe('rejected');
    expect(dataOf(await claim(team, team.admin.token, toReclaim.id)).applying).toBe(true);
  });

  test('releasing a pending request that was never claimed returns it unchanged', async () => {
    const created = await request(team, team.member.token);

    expect(dataOf(await release(team, team.admin.token, created.id))).toEqual(created);
    expect(dataOf(await release(team, team.admin.token, created.id))).toEqual(created);
  });

  test('releasing is refused for decided, unknown and other-team requests and for non-managers', async () => {
    const created = await request(team, team.member.token);
    const decided = await request(team, team.third.token);
    await approveOk(team, team.admin.token, decided.id);
    dataOf(await claim(team, team.admin.token, created.id));

    const closed = await release(team, team.admin.token, decided.id);
    expect([closed.status, errorCodeOf(closed)]).toEqual([409, 'PARKING_REQUEST_CLOSED']);
    expect(errorCodeOf(await release(team, team.admin.token, 'no-such-request'))).toBe('PARKING_REQUEST_NOT_FOUND');
    expect(errorCodeOf(await release(team, team.outsider.token, created.id))).toBe('PARKING_REQUEST_NOT_FOUND');
    expect(errorCodeOf(await release(team, team.member.token, created.id))).toBe('FORBIDDEN');
    expect(errorCodeOf(await release(team, team.admin.token, ''))).toBe('VALIDATION');
    expect(dataOf(await item(team, team.admin.token, created.id)).applying).toBe(true);
  });
});

describe('parking requests: approving needs the claim', () => {
  test('a pending request that was not claimed cannot be approved', async () => {
    const created = await request(team, team.member.token);

    const res = await approve(team, team.admin.token, created.id);

    expect(res.status).toBe(400);
    expect(res.body.error).toEqual({ code: 'VALIDATION', message: '할인권 적용을 시작한 신청만 승인할 수 있습니다.' });
    expect(dataOf(await item(team, team.admin.token, created.id))).toMatchObject({ state: 'pending', applying: false });
  });

  test('approving a claimed request clears the claim', async () => {
    const created = await request(team, team.member.token);
    dataOf(await claim(team, team.admin.token, created.id));

    const approved = dataOf(await approve(team, team.admin.token, created.id));

    expect(approved).toMatchObject({ state: 'approved', applying: false });
    expect(claimRow(created.id)).toEqual({ applying_since: null, applying_by_user_id: null });
    expect(errorCodeOf(await claim(team, team.admin.token, created.id))).toBe('PARKING_REQUEST_CLOSED');
    expect(errorCodeOf(await release(team, team.admin.token, created.id))).toBe('PARKING_REQUEST_CLOSED');
  });

  test('after a release the request must be claimed again before approving', async () => {
    const created = await request(team, team.member.token);
    dataOf(await claim(team, team.admin.token, created.id));
    dataOf(await release(team, team.admin.token, created.id));

    expect(errorCodeOf(await approve(team, team.admin.token, created.id))).toBe('VALIDATION');
  });
});

describe('parking requests: claims and people', () => {
  test('a claim survives a manager change: the new manager may approve or release it, the old one may not', async () => {
    const toApprove = await request(team, team.third.token);
    const toRelease = await request(team, team.third.token);
    dataOf(await claim(team, team.admin.token, toApprove.id));
    dataOf(await claim(team, team.admin.token, toRelease.id));

    dataOf(await assignManager(team, team.member.user.id));

    const pending = dataOf(await listRequests(team, team.member.token, 'pending'));
    expect(pending.items.map((i) => i.applying)).toEqual([true, true]);
    expect(errorCodeOf(await claim(team, team.member.token, toApprove.id))).toBe('PARKING_REQUEST_APPLYING');
    expect(errorCodeOf(await approve(team, team.admin.token, toApprove.id))).toBe('FORBIDDEN');
    expect(errorCodeOf(await release(team, team.admin.token, toRelease.id))).toBe('FORBIDDEN');
    expect(dataOf(await approve(team, team.member.token, toApprove.id))).toMatchObject({
      state: 'approved',
      decidedBy: { nickname: 'member_1' },
    });
    expect(dataOf(await release(team, team.member.token, toRelease.id)).applying).toBe(false);
  });

  test('a claim survives the claimer leaving the team; only the name is dropped', async () => {
    dataOf(await assignManager(team, team.member.user.id));
    dataOf(await pushAccount(team, team.member.token));
    const created = await request(team, team.third.token);
    const claimedAt = team.ctx.clock.now();
    dataOf(await claim(team, team.member.token, created.id));

    dataOf(await call(team.ctx, 'POST', '/teams/mine/leave', { token: team.member.token }));

    expect(claimRow(created.id)).toEqual({ applying_since: claimedAt, applying_by_user_id: null });
    expect(dataOf(await item(team, team.admin.token, created.id)).applying).toBe(true);
    expect(errorCodeOf(await cancel(team, team.third.token, created.id))).toBe('PARKING_REQUEST_APPLYING');
    expect(dataOf(await release(team, team.admin.token, created.id)).applying).toBe(false);
  });

  test('a requester who leaves takes a claimed request with them', async () => {
    const created = await request(team, team.member.token);
    dataOf(await claim(team, team.admin.token, created.id));

    dataOf(await call(team.ctx, 'POST', '/teams/mine/leave', { token: team.member.token }));

    expect(errorCodeOf(await approve(team, team.admin.token, created.id))).toBe('PARKING_REQUEST_NOT_FOUND');
    expect((await overview(team, team.admin.token)).pendingCount).toBe(0);
  });
});
