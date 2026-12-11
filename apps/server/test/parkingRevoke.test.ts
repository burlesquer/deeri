import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { call, dataOf, errorCodeOf, realNameFor, teamInvariantViolations } from './helpers/testApp.js';
import { createSpaceTeam, nowIso, tick } from './helpers/teamSpace.js';
import {
  approve,
  approveOk,
  assignManager,
  cancel,
  claim,
  claimRevoke,
  item,
  listRequests,
  mine,
  overview,
  pushAccount,
  reject,
  release,
  releaseRevoke,
  request,
  revoke,
  revokeOk,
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

const markRow = (id: string) =>
  team.ctx.db.prepare('SELECT revoking_since, revoking_by_user_id FROM parking_requests WHERE id = ?').get(id);
const NO_MARK = { revoking_since: null, revoking_by_user_id: null };
/** 팀원이 낸 신청을 승인까지 마친다. */
const approvedRequest = async (token: string = team.member.token) =>
  approveOk(team, team.admin.token, (await request(team, token)).id);

describe('parking requests: claiming before revoking', () => {
  test('the manager marks an approved request as revoking; it stays approved everywhere', async () => {
    const approved = await approvedRequest();
    const markedAt = team.ctx.clock.now();

    const res = await claimRevoke(team, team.admin.token, approved.id);

    expect(res.status).toBe(200);
    expect(dataOf(res)).toEqual({ ...approved, revoking: true });
    expect(markRow(approved.id)).toEqual({ revoking_since: markedAt, revoking_by_user_id: team.admin.user.id });
    expect(dataOf(await item(team, team.admin.token, approved.id)).revoking).toBe(true);
    expect(dataOf(await listRequests(team, team.admin.token, 'done')).items.map((i) => [i.state, i.revoking])).toEqual([
      ['approved', true],
    ]);
    expect(dataOf(await mine(team, team.member.token)).items.map((i) => [i.state, i.revoking])).toEqual([
      ['approved', true],
    ]);
  });

  test('a second mark is refused, also for the one who holds it, and of two sent at once exactly one wins', async () => {
    const first = await approvedRequest();
    const second = await approvedRequest();
    dataOf(await claimRevoke(team, team.admin.token, first.id));

    const again = await claimRevoke(team, team.admin.token, first.id);
    const race = await Promise.all([
      claimRevoke(team, team.admin.token, second.id),
      claimRevoke(team, team.admin.token, second.id),
    ]);

    expect([again.status, errorCodeOf(again)]).toEqual([409, 'PARKING_REQUEST_APPLYING']);
    expect(race.map((res) => res.status).sort()).toEqual([200, 409]);
    expect(race.map(errorCodeOf).filter((code) => code !== null)).toEqual(['PARKING_REQUEST_APPLYING']);
  });

  test('only an approved request of the team can be marked; the body is validated', async () => {
    const approved = await approvedRequest();
    const pending = await request(team, team.member.token);
    const applying = await request(team, team.member.token);
    dataOf(await claim(team, team.admin.token, applying.id));
    const rejected = await request(team, team.third.token);
    dataOf(await reject(team, team.admin.token, rejected.id));
    const revoked = await revokeOk(team, team.admin.token, (await approvedRequest(team.third.token)).id);

    for (const { id } of [pending, applying, rejected, revoked]) {
      const res = await claimRevoke(team, team.admin.token, id);
      expect([res.status, errorCodeOf(res)]).toEqual([409, 'PARKING_REQUEST_CLOSED']);
    }
    expect(errorCodeOf(await claimRevoke(team, team.admin.token, 'no-such-request'))).toBe('PARKING_REQUEST_NOT_FOUND');
    expect(errorCodeOf(await claimRevoke(team, team.outsider.token, approved.id))).toBe('PARKING_REQUEST_NOT_FOUND');
    expect(errorCodeOf(await claimRevoke(team, team.member.token, approved.id))).toBe('FORBIDDEN');
    expect(errorCodeOf(await claimRevoke(team, team.admin.token, ''))).toBe('VALIDATION');
    expect(markRow(approved.id)).toEqual(NO_MARK);
  });

  test('releasing clears the mark and is idempotent; the request can be marked again', async () => {
    const approved = await approvedRequest();
    dataOf(await claimRevoke(team, team.admin.token, approved.id));

    expect(dataOf(await releaseRevoke(team, team.admin.token, approved.id))).toEqual(approved);
    expect(dataOf(await releaseRevoke(team, team.admin.token, approved.id))).toEqual(approved);
    expect(markRow(approved.id)).toEqual(NO_MARK);
    expect(dataOf(await claimRevoke(team, team.admin.token, approved.id)).revoking).toBe(true);
  });

  test('releasing is refused for requests that are not approved, unknown or another team\'s, and for non-managers', async () => {
    const approved = await approvedRequest();
    dataOf(await claimRevoke(team, team.admin.token, approved.id));
    const pending = await request(team, team.member.token);
    const revoked = await revokeOk(team, team.admin.token, (await approvedRequest(team.third.token)).id);

    for (const { id } of [pending, revoked]) {
      const res = await releaseRevoke(team, team.admin.token, id);
      expect([res.status, errorCodeOf(res)]).toEqual([409, 'PARKING_REQUEST_CLOSED']);
    }
    expect(errorCodeOf(await releaseRevoke(team, team.admin.token, 'no-such-request'))).toBe('PARKING_REQUEST_NOT_FOUND');
    expect(errorCodeOf(await releaseRevoke(team, team.outsider.token, approved.id))).toBe('PARKING_REQUEST_NOT_FOUND');
    expect(errorCodeOf(await releaseRevoke(team, team.member.token, approved.id))).toBe('FORBIDDEN');
    expect(errorCodeOf(await releaseRevoke(team, team.admin.token, ''))).toBe('VALIDATION');
    expect(dataOf(await item(team, team.admin.token, approved.id)).revoking).toBe(true);
  });
});

describe('parking requests: revoking', () => {
  test('revoking a marked request records who and when, keeps the approval and alerts the requester', async () => {
    const approved = await approvedRequest();
    dataOf(await mine(team, team.member.token));
    expect((await overview(team, team.member.token)).unseenCount).toBe(0);
    dataOf(await claimRevoke(team, team.admin.token, approved.id));
    tick(team);
    const revokedAt = nowIso(team);

    const res = await revoke(team, team.admin.token, approved.id);

    expect(res.status).toBe(200);
    expect(dataOf(res)).toEqual({
      ...approved,
      state: 'revoked',
      revoking: false,
      revokedAt,
      revokedBy: { id: team.admin.user.id, nickname: 'admin_1', name: realNameFor('admin_1') },
      seen: false,
    });
    expect(dataOf(res).appliedCarNumber).toBe('12가3456');
    expect(markRow(approved.id)).toEqual(NO_MARK);
    expect((await overview(team, team.member.token)).unseenCount).toBe(1);
    expect(dataOf(await mine(team, team.member.token)).items.map((i) => [i.state, i.seen])).toEqual([['revoked', false]]);
    expect((await overview(team, team.member.token)).unseenCount).toBe(0);
  });

  test('an approved request that was not marked cannot be revoked, nor after a release', async () => {
    const approved = await approvedRequest();

    const unmarked = await revoke(team, team.admin.token, approved.id);
    dataOf(await claimRevoke(team, team.admin.token, approved.id));
    dataOf(await releaseRevoke(team, team.admin.token, approved.id));
    const released = await revoke(team, team.admin.token, approved.id);

    expect(unmarked.status).toBe(400);
    expect(unmarked.body.error).toEqual({
      code: 'VALIDATION',
      message: '적용 취소를 시작한 신청만 취소 처리할 수 있습니다.',
    });
    expect(errorCodeOf(released)).toBe('VALIDATION');
    expect(dataOf(await item(team, team.admin.token, approved.id))).toMatchObject({ state: 'approved', revokedAt: null });
  });

  test('requests that are not approved are closed; unknown and other-team requests are not found', async () => {
    const pending = await request(team, team.member.token);
    const rejected = await request(team, team.third.token);
    dataOf(await reject(team, team.admin.token, rejected.id));
    const revoked = await revokeOk(team, team.admin.token, (await approvedRequest()).id);
    const approved = await approvedRequest();
    dataOf(await claimRevoke(team, team.admin.token, approved.id));

    for (const { id } of [pending, rejected, revoked]) {
      const res = await revoke(team, team.admin.token, id);
      expect([res.status, errorCodeOf(res)]).toEqual([409, 'PARKING_REQUEST_CLOSED']);
    }
    expect(errorCodeOf(await revoke(team, team.admin.token, 'no-such-request'))).toBe('PARKING_REQUEST_NOT_FOUND');
    expect(errorCodeOf(await revoke(team, team.outsider.token, approved.id))).toBe('PARKING_REQUEST_NOT_FOUND');
    expect(errorCodeOf(await revoke(team, team.member.token, approved.id))).toBe('FORBIDDEN');
    expect(errorCodeOf(await revoke(team, team.admin.token, ''))).toBe('VALIDATION');
  });

  test('a revoked request is final: no claim, release, approval, rejection or cancel', async () => {
    const revoked = await revokeOk(team, team.admin.token, (await approvedRequest()).id);
    const { token } = team.admin;

    const closed = [
      await claim(team, token, revoked.id),
      await release(team, token, revoked.id),
      await approve(team, token, revoked.id),
      await reject(team, token, revoked.id),
    ];

    for (const res of closed) expect(errorCodeOf(res)).toBe('PARKING_REQUEST_CLOSED');
    expect(errorCodeOf(await cancel(team, team.member.token, revoked.id))).toBe('PARKING_REQUEST_NOT_FOUND');
  });

  test('the done list holds approved, rejected and revoked, newest activity first; revoked is not pending', async () => {
    const a = await approvedRequest();
    const b = await approvedRequest();
    const c = await request(team, team.third.token);
    dataOf(await reject(team, team.admin.token, c.id));
    tick(team);
    // 가장 먼저 승인된 것을 맨 나중에 취소하면 맨 위로 올라온다.
    await revokeOk(team, team.admin.token, a.id);

    const done = dataOf(await listRequests(team, team.admin.token, 'done'));

    expect(done.items.map((i) => [i.id, i.state])).toEqual([
      [a.id, 'revoked'],
      [c.id, 'rejected'],
      [b.id, 'approved'],
    ]);
    expect(done.total).toBe(3);
    expect(dataOf(await listRequests(team, team.admin.token, 'pending')).total).toBe(0);
    expect((await overview(team, team.admin.token)).pendingCount).toBe(0);
  });
});

describe('parking requests: revoking and people', () => {
  test('a mark survives a manager change: the new manager may revoke or release it, the old one may not', async () => {
    const toRevoke = await approvedRequest(team.third.token);
    const toRelease = await approvedRequest(team.third.token);
    dataOf(await claimRevoke(team, team.admin.token, toRevoke.id));
    dataOf(await claimRevoke(team, team.admin.token, toRelease.id));

    dataOf(await assignManager(team, team.member.user.id));

    expect(errorCodeOf(await claimRevoke(team, team.member.token, toRevoke.id))).toBe('PARKING_REQUEST_APPLYING');
    expect(errorCodeOf(await revoke(team, team.admin.token, toRevoke.id))).toBe('FORBIDDEN');
    expect(errorCodeOf(await releaseRevoke(team, team.admin.token, toRelease.id))).toBe('FORBIDDEN');
    expect(dataOf(await revoke(team, team.member.token, toRevoke.id))).toMatchObject({
      state: 'revoked',
      decidedBy: { nickname: 'admin_1' },
      revokedBy: { nickname: 'member_1' },
    });
    expect(dataOf(await releaseRevoke(team, team.member.token, toRelease.id)).revoking).toBe(false);
  });

  test('marks and revocations survive the manager leaving the team; only the names are dropped', async () => {
    dataOf(await assignManager(team, team.member.user.id));
    dataOf(await pushAccount(team, team.member.token));
    const marked = await approveOk(team, team.member.token, (await request(team, team.third.token)).id);
    const revoked = await approveOk(team, team.member.token, (await request(team, team.third.token)).id);
    const markedAt = team.ctx.clock.now();
    dataOf(await claimRevoke(team, team.member.token, marked.id));
    const done = await revokeOk(team, team.member.token, revoked.id);

    dataOf(await call(team.ctx, 'POST', '/teams/mine/leave', { token: team.member.token }));

    expect(markRow(marked.id)).toEqual({ revoking_since: markedAt, revoking_by_user_id: null });
    expect(dataOf(await item(team, team.admin.token, marked.id))).toMatchObject({ revoking: true, decidedBy: null });
    expect(dataOf(await item(team, team.admin.token, revoked.id))).toMatchObject({
      state: 'revoked',
      revokedAt: done.revokedAt,
      revokedBy: null,
      decidedBy: null,
    });
    expect(dataOf(await revoke(team, team.admin.token, marked.id)).revokedBy?.nickname).toBe('admin_1');
  });
});
