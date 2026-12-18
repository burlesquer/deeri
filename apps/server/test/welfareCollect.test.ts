import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import type { WelfareCollectPlanDto, WelfareTransactionsDto } from '@deeri/shared';
import { call, dataOf, errorCodeOf, item, solidPng, teamInvariantViolations } from './helpers/testApp.js';
import {
  countRows,
  createWelfareTeam,
  DAY,
  HOUR,
  kst,
  reportFailure,
  reportVerified,
  upload,
  uploadCapture,
  type WelfareTeam,
} from './helpers/welfare.js';
import { RATE_LIMITS } from '../src/lib/rateLimits.js';

let team: WelfareTeam;
beforeEach(async () => {
  team = await createWelfareTeam();
});
afterEach(async () => {
  expect(teamInvariantViolations(team.ctx.db)).toEqual([]);
  await team.ctx.app.close();
});

const token = () => team.member.token;
const plan = async (t = token()) =>
  dataOf(await call<WelfareCollectPlanDto>(team.ctx, 'GET', '/welfare/collect/plan', { token: t }));
const send = (items: ReturnType<typeof item>[], month?: string, t = token()) => upload(team.ctx, t, items, month);
const goTo = (epochMs: number) => {
  team.ctx.clock.advance(epochMs - team.ctx.clock.now());
  // 세션은 30일이면 끝난다. 달을 넘겨도 같은 토큰을 쓸 수 있게 늘려 둔다.
  team.ctx.db.prepare('UPDATE sessions SET expires_at = ?').run(team.ctx.clock.now() + 30 * DAY);
};
const stored = () =>
  team.ctx.db
    .prepare('SELECT approval_no FROM welfare_transactions WHERE user_id = ? ORDER BY approval_no')
    .all(team.member.user.id)
    .map((row) => row['approval_no']);

describe('GET /welfare/collect/plan', () => {
  test('a user who just verified collects this month and then older ones; last month predates the card, so no capture', async () => {
    expect(await plan()).toEqual({
      blocked: false,
      today: '2026-06-15',
      collectMonths: ['2026-06', '2026-05', '2026-04'],
      backfillMonths: expect.arrayContaining(['2026-05', '2025-01']),
      captureMonths: [],
      knownApprovalNos: expect.objectContaining({ '2026-06': [], '2026-05': [], '2025-01': [] }),
    });
  });

  test('lists the approval numbers that already have a category, so the PC can skip looking them up', async () => {
    dataOf(await send([item('A1', '2026-06-03', 12_000, '가게', '음식점'), item('A2', '2026-06-04', 5_000)]));
    dataOf(await send([item('M1', '2026-06-04', 5_000, '가게', '카페')], undefined, team.manager.token));

    expect((await plan()).knownApprovalNos).toMatchObject({ '2026-06': ['A1'] });
  });

  test('once the month turns, last month is collected once more and captured until its capture exists', async () => {
    dataOf(await send([item('A1', '2026-06-03', 12_000, '가게', '음식점')]));
    goTo(kst(2026, 7, 1, 0, 5));

    expect(await plan()).toEqual({
      blocked: false,
      today: '2026-07-01',
      collectMonths: ['2026-06', '2026-07'],
      backfillMonths: [],
      captureMonths: ['2026-06'],
      knownApprovalNos: { '2026-06': ['A1'], '2026-07': [] },
    });

    dataOf(await uploadCapture(team.ctx, token(), '2026-06'));

    expect(await plan()).toMatchObject({ collectMonths: ['2026-07', '2026-05', '2026-04'], captureMonths: [] });
    // 다른 사람의 캡처는 내 계획과 무관하다.
    expect(await plan(team.manager.token)).toMatchObject({ captureMonths: ['2026-06'] });
  });

  test('only the previous month is ever asked for, across the year boundary too', async () => {
    goTo(kst(2026, 12, 31, 23, 59));
    expect(await plan()).toMatchObject({ collectMonths: ['2026-11', '2026-12'], captureMonths: ['2026-11'] });

    goTo(kst(2027, 1, 1, 0, 0));
    expect(await plan()).toMatchObject({
      today: '2027-01-01',
      collectMonths: ['2026-12', '2027-01'],
      captureMonths: ['2026-12'],
    });
  });

  test('re-verifying the same card later does not drop last month\'s capture', async () => {
    goTo(kst(2026, 7, 2));
    dataOf(await reportVerified(team.ctx, token(), '5678'));

    expect(await plan()).toMatchObject({ captureMonths: ['2026-06'] });
  });

  test('switching to another card starts over: the month before the switch is not captured', async () => {
    goTo(kst(2026, 7, 2));
    dataOf(await reportVerified(team.ctx, token(), '9999'));

    expect(await plan()).toMatchObject({ collectMonths: ['2026-07', '2026-05', '2026-04'], captureMonths: [] });
  });

  test('a blocked account gets an empty plan', async () => {
    for (let i = 0; i < 3; i += 1) dataOf(await reportFailure(team.ctx, token()));

    expect(await plan()).toEqual({
      blocked: true,
      today: '2026-06-15',
      collectMonths: [],
      backfillMonths: [],
      captureMonths: [],
      knownApprovalNos: {},
    });
  });
});

describe('POST /welfare/collect', () => {
  test('rejects months outside the allowed range', async () => {
    for (const month of ['2024-12', '2026-07']) {
      const res = await send([], month);
      expect(res.status).toBe(400);
      expect(errorCodeOf(res)).toBe('WELFARE_UPLOAD_REJECTED');
    }
    expect(errorCodeOf(await send([], '2025-01'))).toBeNull();
  });

  test('rejects items dated outside the month or in the future, and stores none of the batch', async () => {
    const good = item('A1', '2026-06-03', 12_000);

    for (const bad of [item('X1', '2026-05-31', 1_000), item('X2', '2026-07-01', 1_000), item('X3', '2026-06-16', 1_000)]) {
      const res = await send([good, bad]);
      expect(res.status).toBe(400);
      expect(errorCodeOf(res)).toBe('WELFARE_UPLOAD_REJECTED');
    }
    expect(stored()).toEqual([]);
    // 오늘 날짜까지는 된다.
    expect(errorCodeOf(await send([good, item('T1', '2026-06-15', 1_000)]))).toBeNull();
  });

  test('rejects the same (approval number, date) twice; the same number on another day is a different item', async () => {
    const twice = await send([item('A1', '2026-06-03', 12_000), item('A1', '2026-06-03', 5_000)]);
    expect(errorCodeOf(twice)).toBe('WELFARE_UPLOAD_REJECTED');
    expect(stored()).toEqual([]);

    expect(dataOf(await send([item('A1', '2026-06-03', 12_000), item('A1', '2026-06-04', 5_000)]))).toEqual({
      newCount: 2,
      deferred: false,
    });
  });

  test('the item count and the body size are limited', async () => {
    const many = Array.from({ length: 3001 }, (_, i) => item(`A${i}`, '2026-06-03', 1_000));
    expect(errorCodeOf(await send(many))).toBe('VALIDATION');

    const fat = Array.from({ length: 3000 }, (_, i) => item(`A${i}`, '2026-06-03', 1_000, '가'.repeat(200)));
    expect((await send(fat)).status).toBe(413);
    expect(stored()).toEqual([]);

    // 기본 한도(32KB)는 넘지만 이 라우트의 한도 안이다.
    const plenty = Array.from({ length: 1000 }, (_, i) => item(`A${i}`, '2026-06-03', 1_000, '김밥천국 강남역점'));
    expect(dataOf(await send(plenty))).toEqual({ newCount: 1000, deferred: false });
  });

  test('records when the month was last collected and clears the last error', async () => {
    dataOf(await reportFailure(team.ctx, token(), 'SITE_ERROR'));
    team.ctx.clock.advance(HOUR);

    dataOf(await send([item('A1', '2026-06-03', 12_000)]));

    expect(
      team.ctx.db.prepare('SELECT * FROM welfare_collect_state WHERE user_id = ?').get(team.member.user.id),
    ).toMatchObject({ last_collected_at: team.ctx.clock.now(), last_error: null, last_error_at: null });
    const shown = dataOf(await call<WelfareTransactionsDto>(team.ctx, 'GET', '/welfare/transactions', { token: token() }));
    expect(shown.collectedAt).toBe(new Date(team.ctx.clock.now()).toISOString());
  });

  test('an empty result for a month that had items is deferred once, and applied the second time in a row', async () => {
    dataOf(await send([item('A1', '2026-06-03', 12_000), item('A2', '2026-06-04', 5_000)]));

    expect(dataOf(await send([]))).toEqual({ newCount: 0, deferred: true });
    expect(stored()).toEqual(['A1', 'A2']);

    expect(dataOf(await send([]))).toEqual({ newCount: 0, deferred: false });
    expect(stored()).toEqual([]);
    // 이미 빈 달은 미룰 것이 없다.
    expect(dataOf(await send([]))).toEqual({ newCount: 0, deferred: false });
  });

  test('a non-empty upload in between clears the pending-empty marker', async () => {
    const items = [item('A1', '2026-06-03', 12_000)];
    dataOf(await send(items));
    expect(dataOf(await send([]))).toMatchObject({ deferred: true });

    expect(dataOf(await send(items))).toEqual({ newCount: 0, deferred: false });
    expect(dataOf(await send([]))).toMatchObject({ deferred: true });

    expect(stored()).toEqual(['A1']);
  });

  test('the marker is per month and per user', async () => {
    team.ctx.db
      .prepare(
        `INSERT INTO welfare_transactions (user_id, team_id, approval_no, date, merchant, amount, first_seen_at, acknowledged_at)
         VALUES (?, ?, 'M1', '2026-05-20', '가게', 9000, 1, 1)`,
      )
      .run(team.member.user.id, team.teamId);
    dataOf(await send([item('A1', '2026-06-03', 12_000)]));
    dataOf(await send([item('B1', '2026-06-03', 12_000)], undefined, team.manager.token));

    expect(dataOf(await send([], '2026-05'))).toMatchObject({ deferred: true });
    expect(dataOf(await send([], '2026-06'))).toMatchObject({ deferred: true });
    expect(dataOf(await send([], undefined, team.manager.token))).toMatchObject({ deferred: true });

    expect(dataOf(await send([], '2026-06'))).toMatchObject({ deferred: false });
    expect(stored()).toEqual(['M1']);
    expect(countRows(team.ctx, 'welfare_transactions', `user_id = '${team.manager.user.id}'`)).toBe(1);
  });

  test('the first upload after verification is stored as already seen, month by month up to the verification month', async () => {
    // createWelfareTeam이 6월의 첫 올리기를 이미 했다. 5월은 아직이다.
    expect(dataOf(await send([item('M1', '2026-05-20', 9_000)], '2026-05'))).toEqual({ newCount: 0, deferred: false });
    expect(dataOf(await send([item('M1', '2026-05-20', 9_000), item('M2', '2026-05-21', 1_000)], '2026-05'))).toEqual({
      newCount: 1,
      deferred: false,
    });
    expect(dataOf(await send([item('A1', '2026-06-03', 12_000)]))).toEqual({ newCount: 1, deferred: false });
    expect(countRows(team.ctx, 'welfare_transactions', 'acknowledged_at IS NULL')).toBe(2);
  });

  test('a month that began after the verification is new from its first upload', async () => {
    goTo(kst(2026, 7, 3));

    expect(dataOf(await send([item('J1', '2026-07-01', 4_000)]))).toEqual({ newCount: 1, deferred: false });
  });
});

describe('per-user rate limits on uploads', () => {
  test('captures: 6 a minute per session, not shared with a colleague behind the same IP', async () => {
    const own = await createWelfareTeamLimited();
    try {
      const { max } = RATE_LIMITS.welfareCaptureUpload;
      const png = solidPng();
      const statuses: number[] = [];
      for (let i = 0; i <= max; i += 1) {
        statuses.push((await uploadCapture(own.ctx, own.member.token, '2026-05', png)).status);
      }

      expect(max).toBe(6);
      expect(statuses.slice(0, max)).toEqual(Array(max).fill(200));
      expect(statuses[max]).toBe(429);
      expect((await uploadCapture(own.ctx, own.manager.token, '2026-05', png)).status).toBe(200);
    } finally {
      await own.ctx.app.close();
    }
  });

  test('item uploads and the read routes are limited too', async () => {
    const own = await createWelfareTeamLimited();
    try {
      const collectMax = RATE_LIMITS.welfareCollect.max;
      const statuses: number[] = [];
      // 팀을 만들면서 이미 한 번 올렸다.
      for (let i = 1; i <= collectMax; i += 1) statuses.push((await upload(own.ctx, own.member.token, [])).status);
      expect(statuses.slice(0, collectMax - 1)).toEqual(Array(collectMax - 1).fill(200));
      expect(statuses[collectMax - 1]).toBe(429);

      const readMax = RATE_LIMITS.welfareRead.max;
      let last = 200;
      for (let i = 0; i <= readMax && last === 200; i += 1) {
        last = (await call(own.ctx, 'GET', '/welfare/alarms', { token: own.manager.token })).status;
      }
      expect(last).toBe(429);
      // 세션 없는 요청은 IP로 세고, 401로 끝난다.
      expect((await call(own.ctx, 'GET', '/welfare/overview')).status).toBe(401);
    } finally {
      await own.ctx.app.close();
    }
  });
});

const createWelfareTeamLimited = () => createWelfareTeam(undefined, { rateLimit: true });
