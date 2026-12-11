import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import {
  call,
  createTeamWithAdmin,
  dataOf,
  item,
  PASSWORD,
  signupAndJoin,
  teamInvariantViolations,
} from './helpers/testApp.js';
import {
  countRows,
  createWelfareTeam,
  flush,
  HOUR,
  reportFailure,
  reportVerified,
  setPrevBalance,
  upload,
  uploadCapture,
  verifyCard,
  type WelfareTeam,
} from './helpers/welfare.js';
import { blockedMessage } from '../src/features/welfare/messages.js';

const USER_TABLES = [
  'welfare_accounts',
  'welfare_transactions',
  'welfare_collect_state',
  'welfare_month_state',
  'welfare_captures',
  'welfare_alarms',
  'welfare_prev_balances',
];
const ALL_ON = { briefing: true, newItems: true, capture: true };

let team: WelfareTeam;
beforeEach(async () => {
  team = await createWelfareTeam();
});
afterEach(async () => {
  expect(teamInvariantViolations(team.ctx.db)).toEqual([]);
  await team.ctx.app.close();
});

const alarms = (token: string, body: object = ALL_ON) =>
  call(team.ctx, 'PUT', '/welfare/alarms', { token, body });
/** 기본 봇으로 나간 복리후생비 DM */
const dms = () => team.ctx.sender.notifications;
const briefing = async () => {
  team.ctx.welfare.jobs.briefing();
  await flush();
};
/** PC가 6월 내역을 올린다. */
const collect = async (items: ReturnType<typeof item>[], token = team.member.token) => {
  const result = dataOf(await upload(team.ctx, token, items));
  await flush();
  return result;
};
const block = async (token: string) => {
  for (let i = 0; i < 3; i += 1) dataOf(await reportFailure(team.ctx, token));
  await flush();
};

describe('welfare notifications', () => {
  test('nobody gets a DM until they turn an alarm on', async () => {
    await collect([item('A1', '2026-06-03', 12_000)]);
    await briefing();
    await uploadCapture(team.ctx, team.member.token, '2026-05');
    await flush();

    expect(dms()).toEqual([]);
  });

  test('new items are announced once, only to the uploader who has that alarm on', async () => {
    dataOf(await alarms(team.member.token, { briefing: false, newItems: true, capture: false }));

    const first = await collect([item('A1', '2026-06-03', 12_000, '김밥천국')]);

    expect(first).toEqual({ newCount: 1, deferred: false });
    expect(dms().map((n) => n.slackId)).toEqual(['U0000BBBB']);
    expect(dms()[0]?.text).toContain('💳 6월 법인카드 이용내역 업데이트');
    expect(dms()[0]?.text).toContain('사용금액: 0원 → 12,000원 (+12,000원)');
    expect(dms()[0]?.text).toContain('잔여 복리후생비: 288,000원');
    expect(dms()[0]?.text).toContain('2026-06-03 김밥천국 12,000원');

    team.ctx.clock.advance(HOUR);
    expect(await collect([item('A1', '2026-06-03', 12_000, '김밥천국')])).toEqual({ newCount: 0, deferred: false });
    expect(dms()).toHaveLength(1);

    // 알림을 켜지 않은 관리자가 올린 것은 아무에게도 가지 않는다.
    await collect([item('B1', '2026-06-04', 5_000)], team.manager.token);
    expect(dms()).toHaveLength(1);
  });

  test('the briefing reports the numbers that were uploaded; the server collects nothing itself', async () => {
    dataOf(await alarms(team.member.token, { briefing: true, newItems: false, capture: false }));
    await collect([item('A1', '2026-06-03', 100_000)]);

    await briefing();

    expect(dms()).toHaveLength(1);
    expect(dms()[0]?.slackId).toBe('U0000BBBB');
    expect(dms()[0]?.text).toContain('☀️ 좋은 아침, member_1님! 6월 법인카드 브리핑');
    expect(dms()[0]?.text).toContain('💸 현재 사용금액: 100,000원 (33%)');
    expect(dms()[0]?.text).toContain('💰 남은 잔액: 200,000원');
  });

  test('a user whose balance is still pending keeps collecting but is never messaged', async () => {
    const pending = await signupAndJoin(team.ctx, 'U0000CCCC', 'pending_1', team.code, team.manager.token);
    await verifyCard(team.ctx, pending.token, '7777');
    // 잠겨 있어 알림 화면을 쓸 수 없지만, 설정이 남아 있더라도 보내지 않는다.
    team.ctx.db
      .prepare('INSERT INTO welfare_alarms (user_id, team_id, briefing, new_items, capture) VALUES (?, ?, 1, 1, 1)')
      .run(pending.user.id, team.teamId);
    team.ctx.sender.notifications.length = 0;

    expect(await collect([item('A1', '2026-06-03', 12_000)], pending.token)).toEqual({ newCount: 1, deferred: false });
    await briefing();
    dataOf(await uploadCapture(team.ctx, pending.token, '2026-05'));
    await flush();

    expect(dms()).toEqual([]);
    expect(countRows(team.ctx, 'welfare_transactions', `user_id = '${pending.user.id}'`)).toBe(1);
    expect(countRows(team.ctx, 'welfare_captures', `user_id = '${pending.user.id}'`)).toBe(1);

    await setPrevBalance(team.ctx, team.manager.token, pending.user.id, 0);
    await briefing();
    expect(dms().map((n) => n.slackId)).toEqual(['U0000CCCC']);
  });

  test('a 슬랙 failure does not break the upload or the briefing', async () => {
    dataOf(await alarms(team.member.token));
    team.ctx.sender.failNotifications = true;

    expect(await collect([item('A1', '2026-06-03', 12_000)])).toEqual({ newCount: 1, deferred: false });
    await briefing();

    expect(countRows(team.ctx, 'welfare_transactions')).toBe(1);
  });
});

describe('blocked accounts and DMs', () => {
  test('the block notice is sent exactly once, at the third failure, whatever the alarm settings', async () => {
    dataOf(await reportFailure(team.ctx, team.member.token));
    dataOf(await reportFailure(team.ctx, team.member.token));
    await flush();
    expect(dms()).toEqual([]);

    dataOf(await reportFailure(team.ctx, team.member.token));
    dataOf(await reportFailure(team.ctx, team.member.token));
    dataOf(await reportFailure(team.ctx, team.member.token, 'SITE_ERROR'));
    await flush();

    expect(dms()).toEqual([{ slackId: 'U0000BBBB', text: blockedMessage() }]);
  });

  test('blocking again after a re-verification sends the notice again', async () => {
    await block(team.member.token);
    dataOf(await reportVerified(team.ctx, team.member.token, '5678'));
    await block(team.member.token);

    expect(dms().map((n) => n.text)).toEqual([blockedMessage(), blockedMessage()]);
  });

  test('a user who never verified is told too', async () => {
    const newcomer = await signupAndJoin(team.ctx, 'U0000CCCC', 'newcomer_1', team.code, team.manager.token);
    team.ctx.sender.notifications.length = 0;

    await block(newcomer.token);

    expect(dms()).toEqual([{ slackId: 'U0000CCCC', text: blockedMessage() }]);
  });

  test('the block notice goes through the team bot when one is registered', async () => {
    dataOf(
      await call(team.ctx, 'PUT', '/welfare/admin/slack', {
        token: team.manager.token,
        body: { botToken: 'xoxb-1111-2222-tail' },
      }),
    );
    team.ctx.sender.notifications.length = 0;

    await block(team.member.token);

    expect(team.ctx.slack.sent.map((m) => [m.slackId, m.text])).toEqual([['U0000BBBB', blockedMessage()]]);
    expect(dms()).toEqual([]);
  });

  test('a blocked user gets no other DM: no briefing, and uploads are refused', async () => {
    dataOf(await alarms(team.member.token));
    dataOf(await alarms(team.manager.token));
    await block(team.member.token);
    team.ctx.sender.notifications.length = 0;

    await briefing();
    const refused = await upload(team.ctx, team.member.token, [item('A1', '2026-06-03', 12_000)]);
    await flush();

    expect(refused.status).toBe(403);
    expect(dms().map((n) => n.slackId)).toEqual(['U0000AAAA']);
    expect(countRows(team.ctx, 'welfare_transactions')).toBe(0);

    // 재인증하면 다시 받는다.
    dataOf(await reportVerified(team.ctx, team.member.token, '5678'));
    team.ctx.sender.notifications.length = 0;
    await briefing();
    expect(dms().map((n) => n.slackId).sort()).toEqual(['U0000AAAA', 'U0000BBBB']);
  });
});

describe('runDue', () => {
  const at = (hour: number, minute: number) => {
    const target = Date.UTC(2026, 5, 15, hour - 9, minute);
    team.ctx.clock.advance(target - team.ctx.clock.now());
  };
  const jobsRun = () =>
    team.ctx.db
      .prepare('SELECT job, run_key FROM welfare_job_runs ORDER BY job')
      .all()
      .map((row) => `${String(row['job'])}:${String(row['run_key'])}`);

  test('runs what is due once and marks it', async () => {
    dataOf(await alarms(team.member.token));
    at(10, 30);

    await team.ctx.welfare.jobs.runDue();
    await team.ctx.welfare.jobs.runDue();
    await flush();

    expect(jobsRun()).toEqual(['briefing:2026-06-15', 'purge:2026-06-15']);
    expect(dms().filter((n) => n.text.includes('브리핑'))).toHaveLength(1);
  });

  test('later the same day nothing more is due; the next morning the briefing goes out again', async () => {
    dataOf(await alarms(team.member.token));
    at(10, 30);
    await team.ctx.welfare.jobs.runDue();
    at(23, 59);
    await team.ctx.welfare.jobs.runDue();
    await flush();
    expect(dms()).toHaveLength(1);

    at(24 + 9, 29);
    await team.ctx.welfare.jobs.runDue();
    await flush();
    expect(jobsRun()).toContain('purge:2026-06-16');
    expect(dms()).toHaveLength(1);

    at(24 + 9, 30);
    await team.ctx.welfare.jobs.runDue();
    await flush();
    expect(dms()).toHaveLength(2);
  });

  test('overlapping ticks do not send the briefing twice', async () => {
    dataOf(await alarms(team.member.token));
    at(10, 30);

    await Promise.all([team.ctx.welfare.jobs.runDue(), team.ctx.welfare.jobs.runDue()]);
    await flush();

    expect(dms()).toHaveLength(1);
  });

  test('a job that throws is logged and does not stop the others', async () => {
    dataOf(await alarms(team.member.token));
    at(10, 30);
    team.ctx.db.exec('ALTER TABLE welfare_captures RENAME TO welfare_captures_gone');
    try {
      await team.ctx.welfare.jobs.runDue();
      await flush();
    } finally {
      team.ctx.db.exec('ALTER TABLE welfare_captures_gone RENAME TO welfare_captures');
    }

    expect(jobsRun()).toEqual(['briefing:2026-06-15', 'purge:2026-06-15']);
    expect(dms()).toHaveLength(1);
  });
});

describe('welfare data cleanup', () => {
  const rowsOf = (userId: string) =>
    USER_TABLES.map((table) => countRows(team.ctx, table, `user_id = '${userId}'`));
  const fill = async () => {
    for (const token of [team.member.token, team.manager.token]) {
      dataOf(await alarms(token));
      await collect([item('A1', '2026-06-03', 12_000)], token);
      dataOf(await uploadCapture(team.ctx, token, '2026-05'));
    }
  };
  const dirOf = (userId: string) => join(team.ctx.capturesDir, team.teamId, userId);

  test('leaving the team removes that user\'s welfare rows and capture files, nobody else\'s', async () => {
    await fill();
    expect(rowsOf(team.member.user.id)).toEqual([1, 1, 1, 1, 1, 1, 1]);

    dataOf(await call(team.ctx, 'POST', '/teams/mine/leave', { token: team.member.token }));

    expect(rowsOf(team.member.user.id)).toEqual([0, 0, 0, 0, 0, 0, 0]);
    expect(rowsOf(team.manager.user.id)).toEqual([1, 1, 1, 1, 1, 1, 1]);
    expect(existsSync(dirOf(team.member.user.id))).toBe(false);
    expect(existsSync(dirOf(team.manager.user.id))).toBe(true);
  });

  test('deleting the account does the same, and drops the login-failure counter with the user', async () => {
    await fill();
    dataOf(await reportFailure(team.ctx, team.member.token));
    expect(countRows(team.ctx, 'welfare_login_failures')).toBe(1);

    dataOf(
      await call(team.ctx, 'POST', '/me/delete', { token: team.member.token, body: { currentPassword: PASSWORD } }),
    );

    expect(rowsOf(team.member.user.id)).toEqual([0, 0, 0, 0, 0, 0, 0]);
    expect(countRows(team.ctx, 'welfare_login_failures')).toBe(0);
    expect(existsSync(dirOf(team.member.user.id))).toBe(false);
  });

  test('when the last member leaves, the team\'s welfare data and files all go', async () => {
    await fill();
    dataOf(await call(team.ctx, 'PUT', '/welfare/admin/credit', { token: team.manager.token, body: { monthlyCredit: 1 } }));
    dataOf(await call(team.ctx, 'POST', '/teams/mine/leave', { token: team.member.token }));

    dataOf(await call(team.ctx, 'POST', '/teams/mine/leave', { token: team.manager.token }));

    for (const table of [...USER_TABLES, 'welfare_team_credits', 'welfare_team_slack']) {
      expect([table, countRows(team.ctx, table)]).toEqual([table, 0]);
    }
    expect(existsSync(join(team.ctx.capturesDir, team.teamId))).toBe(false);
  });

  test('creating a team needs no welfare setup on the server', async () => {
    const created = await createTeamWithAdmin(team.ctx, 'U0000DDDD', 'other_admin', '다른팀');

    for (const table of [...USER_TABLES, 'welfare_team_credits', 'welfare_team_slack']) {
      expect(countRows(team.ctx, table, `team_id = '${created.team.id}'`)).toBe(0);
    }
  });
});

describe('re-verifying with another card', () => {
  const dirOf = (userId: string) => join(team.ctx.capturesDir, team.teamId, userId);

  test('wipes the old card\'s transactions, captures (rows and files) and collect state, but keeps the entered balance', async () => {
    const userId = team.member.user.id;
    await setPrevBalance(team.ctx, team.manager.token, userId, 77_000);
    dataOf(await alarms(team.member.token));
    await collect([item('A1', '2026-06-03', 12_000)]);
    await collect([item('M1', '2026-06-03', 9_000)], team.manager.token);
    dataOf(await uploadCapture(team.ctx, team.member.token, '2026-05'));
    dataOf(await uploadCapture(team.ctx, team.manager.token, '2026-05'));
    dataOf(await reportFailure(team.ctx, team.member.token, 'CARD_NOT_FOUND'));
    team.ctx.clock.advance(HOUR);

    const account = dataOf(await reportVerified(team.ctx, team.member.token, '9999'));

    expect(account).toMatchObject({ status: 'verified', verified: { cardSuffix: '9999' } });
    for (const table of ['welfare_transactions', 'welfare_captures', 'welfare_collect_state', 'welfare_month_state']) {
      expect([table, countRows(team.ctx, table, `user_id = '${userId}'`)]).toEqual([table, 0]);
      expect([table, countRows(team.ctx, table, `user_id = '${team.manager.user.id}'`)]).toEqual([table, 1]);
    }
    expect(existsSync(dirOf(userId))).toBe(false);
    expect(existsSync(dirOf(team.manager.user.id))).toBe(true);
    expect(team.ctx.db.prepare('SELECT amount FROM welfare_prev_balances WHERE user_id = ?').get(userId)).toEqual({
      amount: 77_000,
    });
    expect(countRows(team.ctx, 'welfare_alarms', `user_id = '${userId}'`)).toBe(1);
    expect(
      team.ctx.db.prepare('SELECT verified_at = first_verified_at AS same FROM welfare_accounts WHERE user_id = ?').get(userId),
    ).toEqual({ same: 1 });
  });

  test('the first upload after the switch is stored as already seen, without a DM', async () => {
    dataOf(await alarms(team.member.token));
    await collect([item('A1', '2026-06-03', 12_000)]);
    team.ctx.sender.notifications.length = 0;
    dataOf(await reportVerified(team.ctx, team.member.token, '9999'));

    const first = await collect([item('N1', '2026-06-05', 30_000), item('N2', '2026-06-06', 1_000)]);

    expect(first).toEqual({ newCount: 0, deferred: false });
    expect(countRows(team.ctx, 'welfare_transactions', 'acknowledged_at IS NULL')).toBe(0);
    expect(dms()).toEqual([]);

    expect(await collect([item('N1', '2026-06-05', 30_000), item('N2', '2026-06-06', 1_000), item('N3', '2026-06-07', 500)])).toEqual({
      newCount: 1,
      deferred: false,
    });
    expect(dms()).toHaveLength(1);
  });

  test('re-verifying the same card keeps everything', async () => {
    await collect([item('A1', '2026-06-03', 12_000)]);
    dataOf(await uploadCapture(team.ctx, team.member.token, '2026-05'));
    team.ctx.clock.advance(HOUR);

    dataOf(await reportVerified(team.ctx, team.member.token, '5678'));

    expect(countRows(team.ctx, 'welfare_transactions')).toBe(1);
    expect(countRows(team.ctx, 'welfare_captures')).toBe(1);
    expect(existsSync(dirOf(team.member.user.id))).toBe(true);
    expect(
      team.ctx.db
        .prepare('SELECT verified_at > first_verified_at AS later FROM welfare_accounts WHERE user_id = ?')
        .get(team.member.user.id),
    ).toEqual({ later: 1 });
  });
});
