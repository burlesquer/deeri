import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import type {
  WelfareCollectPlanDto,
  WelfareCollectStatusDto,
  WelfareSummaryDto,
  WelfareTransactionsDto,
} from '@deeri/shared';
import { call, dataOf, item, teamInvariantViolations } from './helpers/testApp.js';
import {
  countRows,
  createWelfareTeam,
  DAY,
  flush,
  HOUR,
  kst,
  reportFailure,
  reportVerified,
  upload,
  uploadCapture,
  type WelfareTeam,
} from './helpers/welfare.js';

// 2026-06-15에 막 인증한 팀. 조회할 수 있는 옛 달은 2025-01 ~ 2026-05, 열일곱 달이다.
const OLD_MONTHS = 17;

let team: WelfareTeam;
beforeEach(async () => {
  team = await createWelfareTeam();
  // 알림은 기본이 꺼짐이다. 켜 둬야 "옛 내역은 알리지 않는다"가 뜻이 있다.
  const body = { briefing: true, newItems: true, capture: true };
  dataOf(await call(team.ctx, 'PUT', '/welfare/alarms', { token: team.member.token, body }));
});
afterEach(async () => {
  expect(teamInvariantViolations(team.ctx.db)).toEqual([]);
  await team.ctx.app.close();
});

const token = () => team.member.token;
const get = async <T>(url: string, t = token()) => dataOf(await call<T>(team.ctx, 'GET', url, { token: t }));
const planned = async () => (await get<WelfareCollectPlanDto>('/welfare/collect/plan')).collectMonths;
const send = async (month: string, items: ReturnType<typeof item>[] = []) =>
  dataOf(await upload(team.ctx, token(), items, month));
const goTo = (epochMs: number) => {
  team.ctx.clock.advance(epochMs - team.ctx.clock.now());
  team.ctx.db.prepare('UPDATE sessions SET expires_at = ?').run(team.ctx.clock.now() + 30 * DAY);
};
const lastErrorOfMember = async () =>
  (await get<WelfareCollectStatusDto>('/welfare/admin/collect-status', team.manager.token)).members.find(
    (member) => member.userId === team.member.user.id,
  )?.lastError;

/** 계획이 이번 달만 남을 때까지 한 시간에 한 번씩 돈다. 옛 달을 한 순서를 돌려준다. */
const runUntilFilled = async (): Promise<string[]> => {
  const filled: string[] = [];
  for (let run = 0; run < OLD_MONTHS * 2; run += 1) {
    const [current, ...old] = await planned();
    if (old.length === 0) return filled;
    await send(current ?? '');
    for (const month of old) {
      await send(month);
      filled.push(month);
    }
    team.ctx.clock.advance(HOUR);
  }
  throw new Error('the backfill never finished');
};

describe('filling the months before the verification', () => {
  test('goes back to January of last year, newest first, each month once, and then stops', async () => {
    const filled = await runUntilFilled();

    expect(filled).toHaveLength(OLD_MONTHS);
    expect(filled[0]).toBe('2026-05');
    expect(filled.at(-1)).toBe('2025-01');
    expect(filled).toEqual([...new Set(filled)].sort().reverse());
    expect(await planned()).toEqual(['2026-06']);
  });

  test('the new app gets every old month at once; after that only new purchases pile up, flagged and announced', async () => {
    const { backfillMonths } = await get<WelfareCollectPlanDto>('/welfare/collect/plan');
    expect(backfillMonths).toHaveLength(OLD_MONTHS);
    expect([backfillMonths[0], backfillMonths.at(-1)]).toEqual(['2026-05', '2025-01']);
    for (const month of backfillMonths) await send(month, [item(`OLD${month}`, `${month}-10`, 1_000)]);

    expect(await get<WelfareCollectPlanDto>('/welfare/collect/plan')).toMatchObject({
      collectMonths: ['2026-06'],
      backfillMonths: [],
    });
    await flush();
    expect(team.ctx.sender.notifications).toEqual([]);

    expect(await send('2026-06', [item('N1', '2026-06-15', 8_000, '새 가게')])).toMatchObject({ newCount: 1 });
    await flush();
    const shown = await get<WelfareTransactionsDto>('/welfare/transactions?from=2025-01-01&to=2026-06-15');
    expect(shown.newItems.map((one) => one.merchant)).toEqual(['새 가게']);
    expect(shown.items).toHaveLength(OLD_MONTHS + 1);
    expect(team.ctx.sender.notifications).toHaveLength(1);
  });

  test('installed apps run three months at most: this month first, then two old ones', async () => {
    expect(await planned()).toEqual(['2026-06', '2026-05', '2026-04']);
  });

  test('old items can be looked up but are never new, send no DM and leave the balance alone', async () => {
    const before = await get<WelfareSummaryDto>('/welfare/summary');

    expect(await send('2026-05', [item('M1', '2026-05-20', 9_000, '옛날 가게')])).toEqual({ newCount: 0, deferred: false });
    await flush();

    const shown = await get<WelfareTransactionsDto>('/welfare/transactions?from=2026-05-01&to=2026-06-15');
    expect(shown.items.map((one) => one.merchant)).toEqual(['옛날 가게']);
    expect(shown.newItems).toEqual([]);
    expect(team.ctx.sender.notifications).toEqual([]);
    expect(await get<WelfareSummaryDto>('/welfare/summary')).toEqual(before);
  });

  test('the capture of last month comes first; old months wait so they cannot hold it up', async () => {
    goTo(kst(2026, 7, 1));
    expect(await planned()).toEqual(['2026-06', '2026-07']);

    dataOf(await uploadCapture(team.ctx, token(), '2026-06'));
    expect(await planned()).toEqual(['2026-07', '2026-05', '2026-04']);
  });

  test('a month missed after the balance was entered is not filled, since that would change the balance', async () => {
    goTo(kst(2026, 9, 2));
    dataOf(await uploadCapture(team.ctx, token(), '2026-08'));

    // 7월은 비었지만 6월에 기입한 잔액을 굴리는 달이다.
    expect(await planned()).toEqual(['2026-09', '2026-05', '2026-04']);
  });

  test('a missed month from after the verification is still silent when it is filled', async () => {
    team.ctx.db.prepare('DELETE FROM welfare_prev_balances WHERE user_id = ?').run(team.member.user.id);
    goTo(kst(2026, 9, 2));
    await send('2026-08');
    dataOf(await uploadCapture(team.ctx, token(), '2026-08'));
    expect(await planned()).toEqual(['2026-09', '2026-07', '2026-05']);

    expect(await send('2026-07', [item('J1', '2026-07-03', 4_000)])).toMatchObject({ newCount: 0 });
    expect(countRows(team.ctx, 'welfare_transactions', 'acknowledged_at IS NULL')).toBe(0);
  });

  test('verifying the same card again does not start over; another card does', async () => {
    await runUntilFilled();

    dataOf(await reportVerified(team.ctx, token(), '5678'));
    expect(await planned()).toEqual(['2026-06']);

    dataOf(await reportVerified(team.ctx, token(), '9999'));
    expect(await planned()).toEqual(['2026-06', '2026-05', '2026-04']);
  });
});

describe('when the card site fails on an old month', () => {
  const failOldMonth = async () => {
    await planned();
    await send('2026-06');
    team.ctx.clock.advance(60_000);
    dataOf(await reportFailure(team.ctx, token(), 'SITE_ERROR'));
  };

  test('nobody sees an error; the month is retried last and given up after the second failure', async () => {
    await failOldMonth();
    expect(await lastErrorOfMember()).toBeNull();
    expect(await planned()).toEqual(['2026-06', '2026-04', '2026-03']);

    team.ctx.db
      .prepare(
        `INSERT INTO welfare_month_state (user_id, team_id, month, collected_at)
         WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i < 15)
         SELECT ?, ?, strftime('%Y-%m', '2025-01-01', '+' || i || ' months'), 1 FROM n`,
      )
      .run(team.member.user.id, team.teamId);
    expect(await planned()).toEqual(['2026-06', '2026-05']);

    await failOldMonth();
    expect(await planned()).toEqual(['2026-06']);
  });

  test('when the app names the month, exactly that month is charged, however long the run took', async () => {
    await planned();
    await send('2026-06');
    team.ctx.clock.advance(HOUR);
    dataOf(
      await call(team.ctx, 'POST', '/welfare/collect/failure', {
        token: token(),
        body: { reason: 'SITE_ERROR', month: '2025-03' },
      }),
    );

    expect(await lastErrorOfMember()).toBeNull();
    const { backfillMonths } = await get<WelfareCollectPlanDto>('/welfare/collect/plan');
    expect(backfillMonths).toHaveLength(OLD_MONTHS);
    expect(backfillMonths.at(-1)).toBe('2025-03');
  });

  test('a failure naming an old month that is already filled shows nothing', async () => {
    await send('2025-03');
    dataOf(
      await call(team.ctx, 'POST', '/welfare/collect/failure', {
        token: token(),
        body: { reason: 'SITE_ERROR', month: '2025-03' },
      }),
    );

    expect(await lastErrorOfMember()).toBeNull();
    const { backfillMonths } = await get<WelfareCollectPlanDto>('/welfare/collect/plan');
    expect(backfillMonths).not.toContain('2025-03');
  });

  test('a failure of this month is still shown, and costs no old month its turn', async () => {
    team.ctx.clock.advance(HOUR);
    dataOf(await reportFailure(team.ctx, token(), 'SITE_ERROR'));

    expect(await lastErrorOfMember()).toMatchObject({ reason: 'SITE_ERROR' });
    expect(await planned()).toEqual(['2026-06', '2026-05', '2026-04']);
  });

  test('a run restarted minutes after the last one: a failure of this month is not blamed on an old month', async () => {
    await planned();
    await send('2026-06');
    team.ctx.clock.advance(60_000);

    await planned();
    team.ctx.clock.advance(60_000);
    dataOf(await reportFailure(team.ctx, token(), 'SITE_ERROR'));

    expect(await lastErrorOfMember()).toMatchObject({ reason: 'SITE_ERROR' });
    expect(await planned()).toEqual(['2026-06', '2026-05', '2026-04']);
  });

  test('a login failure is always counted, whichever month it came from', async () => {
    await planned();
    await send('2026-06');
    expect(dataOf(await reportFailure(team.ctx, token(), 'LOGIN_FAILED')).loginFailures).toBe(1);
    expect(await lastErrorOfMember()).toMatchObject({ reason: 'LOGIN_FAILED' });
  });
});
