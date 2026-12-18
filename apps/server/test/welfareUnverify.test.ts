import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import type {
  TeamDto,
  WelfareAccountDto,
  WelfareAdminMembersDto,
  WelfareCollectStatusDto,
  WelfareLedgerStatusDto,
  WelfareOverviewDto,
} from '@deeri/shared';
import { call, dataOf, errorCodeOf, item, seedEndedCollection, teamInvariantViolations } from './helpers/testApp.js';
import {
  cardNumberOf,
  countRows,
  createWelfareTeam,
  DAY,
  HOUR,
  reportFailure,
  reportVerified,
  setPrevBalance,
  finishMonth,
  upload,
  uploadCapture,
  type WelfareTeam,
} from './helpers/welfare.js';

const MEMBER_CARD = cardNumberOf('5678');

let team: WelfareTeam;
beforeEach(async () => {
  team = await createWelfareTeam();
});
afterEach(async () => {
  expect(teamInvariantViolations(team.ctx.db)).toEqual([]);
  await team.ctx.app.close();
});

const unverify = (token = team.member.token) =>
  call<WelfareAccountDto>(team.ctx, 'DELETE', '/welfare/account', { token });
const account = async (token = team.member.token) =>
  dataOf(await call<WelfareAccountDto>(team.ctx, 'GET', '/welfare/account', { token }));
const overview = async (token = team.member.token) =>
  dataOf(await call<WelfareOverviewDto>(team.ctx, 'GET', '/welfare/overview', { token }));
const get = (url: string, token = team.member.token) => call(team.ctx, 'GET', url, { token });
const assignManager = async (userId: string) =>
  dataOf(
    await call<TeamDto>(team.ctx, 'POST', '/teams/mine/welfare-manager', {
      token: team.manager.token,
      body: { userId },
    }),
  );
/** 6월 내역 한 건과 5월 캡처 */
const fill = async () => {
  dataOf(await upload(team.ctx, team.member.token, [item('A1', '2026-06-03', 12_000)]));
  dataOf(await uploadCapture(team.ctx, team.member.token, '2026-05'));
};
const memberRows = (table: string) => countRows(team.ctx, table, `user_id = '${team.member.user.id}'`);
const dataRows = () => ['welfare_transactions', 'welfare_captures', 'welfare_collect_state'].map(memberRows);

describe('releasing the welfare account', () => {
  test('the account goes back to not verified', async () => {
    const res = await unverify();

    expect(res.status).toBe(200);
    expect(dataOf(res)).toMatchObject({ status: 'none', verified: null, loginFailures: 0 });
    expect(await account()).toMatchObject({ status: 'none', verified: null });
    expect(memberRows('welfare_accounts')).toBe(0);
    expect(await overview()).toMatchObject({ accountStatus: 'none', balanceReady: false, badges: { account: true } });
  });

  test('collected transactions and captures stay', async () => {
    await fill();

    dataOf(await unverify());

    expect(dataRows()).toEqual([1, 1, 1]);
  });

  test('everything behind verification is locked again, collection included', async () => {
    dataOf(await unverify());

    for (const url of ['/welfare/transactions', '/welfare/summary', '/welfare/alarms', '/welfare/collect/plan']) {
      expect([url, errorCodeOf(await get(url))]).toEqual([url, 'WELFARE_NOT_VERIFIED']);
    }
    expect(errorCodeOf(await upload(team.ctx, team.member.token, []))).toBe('WELFARE_NOT_VERIFIED');
    expect(errorCodeOf(await uploadCapture(team.ctx, team.member.token, '2026-05'))).toBe('WELFARE_NOT_VERIFIED');
  });

  test('someone who is not verified gets the same answer and nothing changes', async () => {
    dataOf(await unverify());

    const again = await unverify();

    expect(again.status).toBe(200);
    expect(dataOf(again)).toMatchObject({ status: 'none', verified: null });
  });

  test('needs a session and a team', async () => {
    expect((await call(team.ctx, 'DELETE', '/welfare/account')).status).toBe(401);
  });
});

describe('the welfare manager cannot release', () => {
  test('the server refuses and the account stays verified', async () => {
    const res = await unverify(team.manager.token);

    expect(res.status).toBe(403);
    expect(errorCodeOf(res)).toBe('FORBIDDEN');
    expect(JSON.stringify(res.body)).toContain('권한을 다른 팀원에게 넘긴 뒤');
    expect((await account(team.manager.token)).status).toBe('verified');
    expect(countRows(team.ctx, 'welfare_prev_balances')).toBe(2);
  });

  test('after handing the role over, the old manager can and the new one cannot', async () => {
    await assignManager(team.member.user.id);

    expect(dataOf(await unverify(team.manager.token)).status).toBe('none');
    expect(errorCodeOf(await unverify(team.member.token))).toBe('FORBIDDEN');
    expect((await account(team.member.token)).status).toBe('verified');
  });
});

describe('login failures survive a release', () => {
  test('the count is kept, so the next failure still blocks', async () => {
    dataOf(await reportFailure(team.ctx, team.member.token));
    dataOf(await reportFailure(team.ctx, team.member.token));

    expect(dataOf(await unverify())).toMatchObject({ status: 'none', loginFailures: 2 });
    expect(dataOf(await reportFailure(team.ctx, team.member.token))).toMatchObject({
      status: 'blocked',
      loginFailures: 3,
    });
  });

  test('a blocked account stays blocked after releasing', async () => {
    for (let i = 0; i < 3; i += 1) dataOf(await reportFailure(team.ctx, team.member.token));

    expect(dataOf(await unverify())).toMatchObject({ status: 'blocked', verified: null, loginFailures: 3 });
    expect(await overview()).toMatchObject({ accountStatus: 'blocked' });
    expect(countRows(team.ctx, 'welfare_login_failures')).toBe(1);
  });
});

describe('verifying again after a release', () => {
  test('the same card picks the kept records back up', async () => {
    await fill();
    dataOf(await unverify());
    team.ctx.clock.advance(HOUR);

    const after = dataOf(await reportVerified(team.ctx, team.member.token, MEMBER_CARD));

    expect(after).toMatchObject({ status: 'verified', verified: { cardSuffix: '5678' } });
    expect(dataRows()).toEqual([1, 1, 1]);
    expect(countRows(team.ctx, 'welfare_released_cards')).toBe(0);
  });

  test('another card wipes the kept records, as a card change always does', async () => {
    await fill();
    dataOf(await unverify());

    dataOf(await reportVerified(team.ctx, team.member.token, cardNumberOf('9999')));

    expect(dataRows()).toEqual([0, 0, 0]);
  });

  test('the same suffix with a different full number is another card too', async () => {
    await fill();
    dataOf(await unverify());

    dataOf(await reportVerified(team.ctx, team.member.token, cardNumberOf('5678', '553112345678')));

    expect(dataRows()).toEqual([0, 0, 0]);
  });

  test('the previous balance must be entered again, like a first verification', async () => {
    dataOf(await unverify());
    expect(memberRows('welfare_prev_balances')).toBe(0);

    dataOf(await reportVerified(team.ctx, team.member.token, MEMBER_CARD));

    expect(errorCodeOf(await get('/welfare/transactions'))).toBe('WELFARE_BALANCE_PENDING');
    const members = dataOf(
      await call<WelfareAdminMembersDto>(team.ctx, 'GET', '/welfare/admin/members', { token: team.manager.token }),
    );
    expect(members.members.find((m) => m.userId === team.member.user.id)).toMatchObject({
      verified: true,
      prevBalance: null,
    });
    await setPrevBalance(team.ctx, team.manager.token, team.member.user.id, 3_000);
    expect((await get('/welfare/transactions')).status).toBe(200);
  });

  test('the card counts as first verified at the new verification', async () => {
    dataOf(await unverify());
    team.ctx.clock.advance(2 * DAY);

    dataOf(await reportVerified(team.ctx, team.member.token, MEMBER_CARD));

    expect(
      team.ctx.db
        .prepare('SELECT verified_at = first_verified_at AS same FROM welfare_accounts WHERE user_id = ?')
        .get(team.member.user.id),
    ).toEqual({ same: 1 });
  });
});

describe('a released member and the manager', () => {
  test('the collect status shows them as not verified, with the last collection kept', async () => {
    dataOf(await unverify());

    const status = dataOf(
      await call<WelfareCollectStatusDto>(team.ctx, 'GET', '/welfare/admin/collect-status', {
        token: team.manager.token,
      }),
    );

    expect(status.members.find((m) => m.userId === team.member.user.id)).toMatchObject({
      accountStatus: 'none',
      lastCollectedAt: expect.stringMatching(/^2026-06-15T/),
    });
  });

  test('they are out of the ledger and never block it', async () => {
    dataOf(await unverify());
    // 5월이 끝났고 취합도 끝났다.
    finishMonth(team.ctx, '2026-05');
    seedEndedCollection(team.ctx.db, team.ctx.clock.now(), team.teamId, 'welfare', '2026-05', [team.manager.user.id, team.member.user.id]);

    const status = dataOf(
      await call<WelfareLedgerStatusDto>(team.ctx, 'GET', '/welfare/admin/ledger/status?month=2026-05', {
        token: team.manager.token,
      }),
    );

    expect(status.ready).toBe(true);
    expect(status.members.map((m) => m.userId)).toEqual([team.manager.user.id]);
    expect(status.excludedNicknames).toEqual([]);
  });

  test('the manager cannot enter a balance for them', async () => {
    dataOf(await unverify());

    const res = await call(team.ctx, 'PUT', `/welfare/admin/members/${team.member.user.id}/prev-balance`, {
      token: team.manager.token,
      body: { amount: 1_000 },
    });

    expect(errorCodeOf(res)).toBe('WELFARE_NOT_VERIFIED');
  });

  test('leaving the team removes what the release kept', async () => {
    await fill();
    dataOf(await unverify());
    expect(countRows(team.ctx, 'welfare_released_cards')).toBe(1);

    expect((await call(team.ctx, 'POST', '/teams/mine/leave', { token: team.member.token, body: {} })).status).toBe(200);

    expect(countRows(team.ctx, 'welfare_released_cards')).toBe(0);
    expect(dataRows()).toEqual([0, 0, 0]);
  });
});
