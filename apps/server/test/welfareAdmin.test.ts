import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import type {
  WelfareAdminMembersDto,
  WelfareCollectStatusDto,
  WelfareCreditDto,
  WelfareLedgerDto,
  WelfareOverviewDto,
  WelfareSlackDto,
  WelfareTransactionsDto,
} from '@deeri/shared';
import {
  call,
  createTeamWithAdmin,
  dataOf,
  DEPARTMENT,
  errorCodeOf,
  item,
  readWorkbook,
  seedEndedCollection,
  signupAndJoin,
  teamInvariantViolations,
  TEST_WELFARE_KEY,
} from './helpers/testApp.js';
import {
  countRows,
  createWelfareTeam,
  DAY,
  flush,
  HOUR,
  reportFailure,
  reportVerified,
  balanceSince,
  setPrevBalance,
  finishMonth,
  requestCollection,
  upload,
  uploadCapture,
  verifyCard,
  type WelfareTeam,
} from './helpers/welfare.js';
import { createSecretBox } from '../src/features/welfare/secretBox.js';

const BOT_TOKEN = 'xoxb-1111-2222-secretTAIL9f3a';

let team: WelfareTeam;
/** 그 달이 끝나고, 전월 잔액이 있는 사람 모두의 취합도 끝났다: 장부를 받을 수 있다. */
const closeMonth = (month: string): void => {
  finishMonth(team.ctx, month);
  const done = team.ctx.db.prepare(`SELECT 1 FROM collections WHERE feature = 'welfare' AND scope = ?`).get(month);
  if (done) return;
  const rows = team.ctx.db.prepare('SELECT DISTINCT user_id AS id FROM welfare_prev_balances').all() as { id: string }[];
  seedEndedCollection(team.ctx.db, team.ctx.clock.now(), team.teamId, 'welfare', month, rows.map(({ id }) => id));
};
beforeEach(async () => {
  team = await createWelfareTeam();
});
afterEach(async () => {
  expect(teamInvariantViolations(team.ctx.db)).toEqual([]);
  await team.ctx.app.close();
});

const mgr = () => team.manager.token;
const get = async <T>(url: string, token = mgr()) => dataOf(await call<T>(team.ctx, 'GET', url, { token }));
const members = () => get<WelfareAdminMembersDto>('/welfare/admin/members');
/** 팀원의 PC가 6월 내역을 올린다. */
const collect = async (items: ReturnType<typeof item>[], token = team.member.token) =>
  dataOf(await upload(team.ctx, token, items));

describe('welfare admin: members and previous balances', () => {
  test('lists every team member with verification state and the entered balance', async () => {
    const newcomer = await signupAndJoin(team.ctx, 'U0000CCCC', 'newcomer_1', team.code, mgr());

    const list = (await members()).members;

    expect(list.map((m) => [m.nickname, m.verified, m.prevBalance])).toEqual([
      ['manager_1', true, 0],
      ['member_1', true, 0],
      ['newcomer_1', false, null],
    ]);
    expect(list[2]).toMatchObject({ userId: newcomer.user.id, slackId: 'U0000CCCC', verifiedAt: null });
    expect(list[0]?.verifiedAt).toMatch(/^2026-06-15T01:/);
  });

  test('a balance can only be entered for a verified member of the same team', async () => {
    const newcomer = await signupAndJoin(team.ctx, 'U0000CCCC', 'newcomer_1', team.code, mgr());
    const other = await createTeamWithAdmin(team.ctx, 'U0000DDDD', 'other_admin', '다른팀');
    const put = (userId: string) =>
      call(team.ctx, 'PUT', `/welfare/admin/members/${userId}/prev-balance`, { token: mgr(), body: { amount: 1 } });

    expect(errorCodeOf(await put(newcomer.user.id))).toBe('WELFARE_NOT_VERIFIED');
    expect(errorCodeOf(await put(other.admin.user.id))).toBe('NOT_FOUND');
    expect(errorCodeOf(await put('nobody'))).toBe('NOT_FOUND');
    expect(countRows(team.ctx, 'welfare_prev_balances')).toBe(2);
  });

  test('a negative balance is stored as entered, up to the same limit as a positive one', async () => {
    const userId = team.member.user.id;
    const put = (amount: number) =>
      call(team.ctx, 'PUT', `/welfare/admin/members/${userId}/prev-balance`, { token: mgr(), body: { amount } });

    const listed = await setPrevBalance(team.ctx, mgr(), userId, -12_300);

    expect(listed.members.find((m) => m.userId === userId)?.prevBalance).toBe(-12_300);
    expect(team.ctx.db.prepare('SELECT amount FROM welfare_prev_balances WHERE user_id = ?').get(userId)).toEqual({
      amount: -12_300,
    });
    dataOf(await put(-100_000_000));
    expect(errorCodeOf(await put(-100_000_001))).toBe('VALIDATION');
    expect(errorCodeOf(await put(-0.5))).toBe('VALIDATION');
  });

  test('zeroing replaces a negative balance too', async () => {
    await setPrevBalance(team.ctx, mgr(), team.member.user.id, -12_300);

    const result = dataOf(
      await call<WelfareAdminMembersDto>(team.ctx, 'POST', '/welfare/admin/prev-balances/zero', { token: mgr() }),
    );

    expect(result.members.find((m) => m.userId === team.member.user.id)?.prevBalance).toBe(0);
  });

  test('the listed balance is rolled forward to the current month', async () => {
    await setPrevBalance(team.ctx, mgr(), team.member.user.id, 50_000);
    await collect([item('A1', '2026-06-03', 100_000)]);

    team.ctx.clock.advance(20 * DAY);

    expect((await members()).members.find((m) => m.nickname === 'member_1')?.prevBalance).toBe(250_000);
  });

  test('the first balance entry acknowledges what piled up while the user was locked out', async () => {
    const late = await signupAndJoin(team.ctx, 'U0000CCCC', 'late_1', team.code, mgr());
    dataOf(await reportVerified(team.ctx, late.token, '7777'));
    // 인증 뒤 첫 올리기는 신규로 치지 않는다.
    await collect([item('A1', '2026-06-03', 12_000)], late.token);
    await collect([item('A1', '2026-06-03', 12_000), item('A2', '2026-06-10', 3_000)], late.token);
    expect(countRows(team.ctx, 'welfare_transactions', `acknowledged_at IS NULL AND user_id = '${late.user.id}'`)).toBe(1);
    expect(dataOf(await call<WelfareOverviewDto>(team.ctx, 'GET', '/welfare/overview', { token: late.token })).badges).toMatchObject({
      transactions: false,
      capture: false,
    });

    await setPrevBalance(team.ctx, mgr(), late.user.id, 0);

    const result = await get<WelfareTransactionsDto>('/welfare/transactions', late.token);
    expect(result.items).toHaveLength(2);
    expect(result.newItems).toEqual([]);
  });

  test('re-entering a balance later does not acknowledge new items again', async () => {
    await collect([item('A1', '2026-06-03', 12_000)]);

    await setPrevBalance(team.ctx, mgr(), team.member.user.id, 500);

    expect((await get<WelfareTransactionsDto>('/welfare/transactions', team.member.token)).newItems).toHaveLength(1);
  });
});

describe('welfare admin: zeroing every previous balance', () => {
  const zero = (token = mgr()) => call<WelfareAdminMembersDto>(team.ctx, 'POST', '/welfare/admin/prev-balances/zero', { token });

  test('sets 0 for every verified member, overwriting what was entered, and skips the unverified', async () => {
    const newcomer = await signupAndJoin(team.ctx, 'U0000CCCC', 'newcomer_1', team.code, mgr());
    await setPrevBalance(team.ctx, mgr(), team.member.user.id, 50_000);

    const result = dataOf(await zero());

    for (const member of result.members) {
      expect(member.prevBalance).toBe(member.verified ? 0 : null);
    }
    expect(result.members.find((m) => m.userId === team.member.user.id)?.prevBalance).toBe(0);
    expect(result.members.find((m) => m.userId === newcomer.user.id)?.prevBalance).toBeNull();
    expect(countRows(team.ctx, 'welfare_prev_balances', `user_id = '${newcomer.user.id}'`)).toBe(0);
  });

  test('opens the history for a member who had no balance yet, without flagging the backlog as new', async () => {
    const late = await signupAndJoin(team.ctx, 'U0000CCCC', 'late_1', team.code, mgr());
    dataOf(await reportVerified(team.ctx, late.token, '7777'));
    await collect([item('A1', '2026-06-03', 12_000)], late.token);
    await collect([item('A1', '2026-06-03', 12_000), item('A2', '2026-06-10', 3_000)], late.token);

    dataOf(await zero());

    const result = await get<WelfareTransactionsDto>('/welfare/transactions', late.token);
    expect(result.items).toHaveLength(2);
    expect(result.newItems).toEqual([]);
  });

  test('only the welfare manager may do it', async () => {
    await setPrevBalance(team.ctx, mgr(), team.member.user.id, 50_000);

    const res = await zero(team.member.token);

    expect(res.status).toBe(403);
    expect((await members()).members.find((m) => m.userId === team.member.user.id)?.prevBalance).toBe(50_000);
  });
});

describe('welfare admin: credit and collect status', () => {
  test('the monthly credit defaults to 300,000 and is stored per team', async () => {
    expect(await get<WelfareCreditDto>('/welfare/admin/credit')).toEqual({ monthlyCredit: 300_000 });

    const res = await call<WelfareCreditDto>(team.ctx, 'PUT', '/welfare/admin/credit', {
      token: mgr(),
      body: { monthlyCredit: 450_000 },
    });

    expect(dataOf(res)).toEqual({ monthlyCredit: 450_000 });
    expect(await get<WelfareCreditDto>('/welfare/admin/credit')).toEqual({ monthlyCredit: 450_000 });
    expect(team.ctx.db.prepare('SELECT * FROM welfare_team_credits').all()).toEqual([
      { team_id: team.teamId, effective_month: '2026-06', amount: 450_000 },
    ]);
  });

  test('changing the credit twice in a month keeps one row', async () => {
    for (const monthlyCredit of [100_000, 0]) {
      dataOf(await call(team.ctx, 'PUT', '/welfare/admin/credit', { token: mgr(), body: { monthlyCredit } }));
    }
    expect(countRows(team.ctx, 'welfare_team_credits')).toBe(1);
    expect(await get<WelfareCreditDto>('/welfare/admin/credit')).toEqual({ monthlyCredit: 0 });
  });

  test('collect status lists every member with account state, last collect, last error and last month\'s capture', async () => {
    // 가입 과정이 시계를 민다. 두 사람이 마지막으로 올린 것은 그 전이다.
    const collectedAt = new Date(team.ctx.clock.now()).toISOString();
    const newcomer = await signupAndJoin(team.ctx, 'U0000CCCC', 'newcomer_1', team.code, mgr());
    team.ctx.clock.advance(HOUR);
    const failedAt = new Date(team.ctx.clock.now()).toISOString();
    dataOf(await reportFailure(team.ctx, team.member.token, 'SITE_ERROR', 'timeout'));
    for (let i = 0; i < 3; i += 1) dataOf(await reportFailure(team.ctx, newcomer.token));
    await uploadCapture(team.ctx, team.member.token, '2026-05');
    await uploadCapture(team.ctx, mgr(), '2026-05');
    const { collection } = dataOf(await requestCollection(team.ctx, mgr(), '2026-05'));
    dataOf(
      await call(team.ctx, 'POST', '/welfare/captures/sign?month=2026-05', {
        token: mgr(),
        body: { strokes: [[{ x: 0.5, y: 0.5 }]] },
      }),
    );
    team.ctx.clock.advance(HOUR);

    const status = await get<WelfareCollectStatusDto>('/welfare/admin/collect-status');

    expect(status).toEqual({
      captureMonth: '2026-05',
      collection: { ...collection, signed: 1 },
      checkedAt: new Date(team.ctx.clock.now()).toISOString(),
      members: [
        {
          userId: team.manager.user.id,
          nickname: 'manager_1',
          character: team.manager.user.character,
          accountStatus: 'verified',
          lastCollectedAt: collectedAt,
          lastError: null,
          lastMonthCapture: 'signed',
          signStatus: 'signed',
        },
        {
          userId: team.member.user.id,
          nickname: 'member_1',
          character: team.member.user.character,
          accountStatus: 'verified',
          lastCollectedAt: collectedAt,
          lastError: { reason: 'SITE_ERROR', at: failedAt },
          lastMonthCapture: 'unsigned',
          signStatus: 'pending',
        },
        {
          userId: newcomer.user.id,
          nickname: 'newcomer_1',
          character: newcomer.user.character,
          accountStatus: 'blocked',
          lastCollectedAt: null,
          lastError: { reason: 'LOGIN_FAILED', at: failedAt },
          lastMonthCapture: 'none',
          signStatus: null,
        },
      ],
    });
  });

  test('a successful upload clears the last error; an unknown stored reason is not shown', async () => {
    dataOf(await reportFailure(team.ctx, team.member.token, 'CARD_NOT_FOUND'));
    const errorOf = async (nickname: string) =>
      (await get<WelfareCollectStatusDto>('/welfare/admin/collect-status')).members.find((m) => m.nickname === nickname)
        ?.lastError;
    expect(await errorOf('member_1')).toMatchObject({ reason: 'CARD_NOT_FOUND' });

    await collect([]);
    expect(await errorOf('member_1')).toBeNull();

    team.ctx.db.prepare(`UPDATE welfare_collect_state SET last_error = 'WORKER_UNAVAILABLE', last_error_at = 1`).run();
    expect(await errorOf('manager_1')).toBeNull();
  });
});

describe('GET /welfare/admin/ledger', () => {
  const ledger = (month = '2026-06') => {
    closeMonth(month);
    return get<WelfareLedgerDto>(`/welfare/admin/ledger?month=${month}`);
  };
  const sheetOf = async (dto: WelfareLedgerDto, name = '2026년 6월') => {
    const workbook = await readWorkbook(Buffer.from(dto.base64, 'base64'));
    expect(workbook.worksheets.map((s) => s.name)).toEqual([name]);
    const sheet = workbook.getWorksheet(name);
    if (!sheet) throw new Error('sheet missing');
    return sheet;
  };
  const namesIn = (sheet: Awaited<ReturnType<typeof sheetOf>>) => {
    const names: unknown[] = [];
    for (let row = 8; sheet.getCell(`B${row}`).value !== '합계'; row += 1) names.push(sheet.getCell(`F${row}`).value);
    return names;
  };

  test('one sheet for the month with full card numbers, real names, numbers, formulas and a total row', async () => {
    await setPrevBalance(team.ctx, mgr(), team.member.user.id, 50_000);
    await collect([item('A1', '2026-06-03', 120_500)]);

    const dto = await ledger();
    const sheet = await sheetOf(dto);

    expect(dto).toMatchObject({ fileName: `2026년_6월_${DEPARTMENT}_픽셀팀_복리후생비.xlsx`, includedCount: 2, excludedNicknames: [] });
    expect(sheet.getCell('B2').value).toBe('부서별 복리후생비 관리대장');
    expect([sheet.getCell('B5').value, sheet.getCell('C5').value]).toEqual(['담당자', 'Name manager']);
    expect(sheet.getCell('B3').value).toBe('** 복리후생비 내역관리(내부 복리후생비 관리용)');
    expect(sheet.getCell('E3').master.address).toBe('B3');
    expect(['C', 'F', 'G', 'H', 'I', 'J', 'K'].map((c) => sheet.getCell(`${c}7`).value)).toEqual([
      '카드번호', '이름', '한도금액', '전월잔액', '사용가능금액', '사용금액', '누적잔액',
    ]);
    expect(['C', 'D', 'E', 'F', 'G', 'H', 'J'].map((c) => sheet.getCell(`${c}9`).value)).toEqual([
      '9420-1234-5678-5678', DEPARTMENT, '픽셀팀', 'Name member', 300_000, 50_000, 120_500,
    ]);
    expect(sheet.getCell('I9').value).toEqual({ formula: 'G9+H9', result: 350_000 });
    expect(sheet.getCell('K9').value).toEqual({ formula: 'I9-J9', result: 229_500 });
    expect(sheet.getCell('C8').value).toBe('9420-1234-5678-1234');
    expect(sheet.getRow(9).height).toBe(18);
    expect(sheet.getCell('C9').alignment).toMatchObject({ vertical: 'middle' });
    expect(sheet.getCell('B10').value).toBe('합계');
    expect(sheet.getCell('G10').value).toEqual({ formula: 'SUM(G8:G9)', result: 600_000 });
    // 300,000 + (350,000 - 120,500)
    expect(sheet.getCell('K10').value).toEqual({ formula: 'SUM(K8:K9)', result: 529_500 });
    expect(sheet.getCell('G9').numFmt).toBe('#,##0');
    // 로그인 아이디는 가린 것조차 장부에 없다.
    expect(Buffer.from(dto.base64, 'base64').includes('wo*')).toBe(false);
  });

  test('a verified member without a balance is left out and named; the download still works', async () => {
    const pending = await signupAndJoin(team.ctx, 'U0000CCCC', 'pending_1', team.code, mgr());
    await verifyCard(team.ctx, pending.token, '7777');
    await signupAndJoin(team.ctx, 'U0000DDDD', 'unverified_1', team.code, mgr());

    const dto = await ledger();

    expect(dto).toMatchObject({ includedCount: 2, excludedNicknames: ['pending_1'] });
    expect(namesIn(await sheetOf(dto))).toEqual(['Name manager', 'Name member']);

    // 그 달이 지난 뒤에 처음 기입했으면 여전히 빠진다.
    await setPrevBalance(team.ctx, mgr(), pending.user.id, 0);
    expect(await ledger()).toMatchObject({ includedCount: 2, excludedNicknames: ['pending_1'] });

    // 잔액이 있어도 취합하지 않은 사람은 들어가지 않는다. 더는 잔액이 없어 빠진 사람이 아니므로 이름도 적지 않는다.
    balanceSince(team.ctx, pending.user.id, '2026-06');
    expect(await ledger()).toMatchObject({ includedCount: 2, excludedNicknames: [] });

    team.ctx.db.prepare('INSERT INTO collection_members (collection_id, user_id, signed_at) SELECT id, ?, 1 FROM collections').run(pending.user.id);
    const after = await ledger();
    expect(after).toMatchObject({ includedCount: 3, excludedNicknames: [] });
    expect(namesIn(await sheetOf(after))).toEqual(['Name manager', 'Name member', 'Name pending']);
  });

  test('the manager\'s own missing balance only leaves the manager out', async () => {
    team.ctx.db.prepare('DELETE FROM welfare_prev_balances WHERE user_id = ?').run(team.manager.user.id);

    const dto = await ledger();
    const sheet = await sheetOf(dto);

    expect(dto).toMatchObject({ includedCount: 1, excludedNicknames: ['manager_1'] });
    expect(namesIn(sheet)).toEqual(['Name member']);
    expect(sheet.getCell('B9').value).toBe('합계');
  });

  test('a past month uses that month\'s balance, credit and usage', async () => {
    team.ctx.db.prepare(`UPDATE welfare_prev_balances SET month = '2026-04', amount = 10000`).run();
    team.ctx.db
      .prepare(
        `INSERT INTO welfare_transactions (user_id, team_id, approval_no, date, merchant, amount, first_seen_at, acknowledged_at)
         VALUES (?, ?, 'P1', '2026-04-10', '가게', 60000, 1, 1), (?, ?, 'P2', '2026-05-10', '가게', 40000, 1, 1)`,
      )
      .run(team.member.user.id, team.teamId, team.member.user.id, team.teamId);

    const dto = await ledger('2026-05');
    const sheet = await sheetOf(dto, '2026년 5월');

    expect(dto.fileName).toBe(`2026년_5월_${DEPARTMENT}_픽셀팀_복리후생비.xlsx`);
    expect(['G', 'H', 'J'].map((c) => sheet.getCell(`${c}9`).value)).toEqual([300_000, 250_000, 40_000]);
    expect(sheet.getCell('K9').value).toEqual({ formula: 'I9-J9', result: 510_000 });
  });

  test('after the balance is corrected later, a past month keeps the balance it had; the corrected one counts from its own month', async () => {
    const { ctx, member } = team;
    // 세션은 30일이면 끝난다. 석 달 뒤에도 같은 토큰을 쓰게 늘려 둔다.
    ctx.db.prepare('UPDATE sessions SET expires_at = ?').run(ctx.clock.now() + 200 * 24 * 60 * 60 * 1000);
    await setPrevBalance(ctx, mgr(), member.user.id, 100_000);
    const balanceIn = async (month: string) => (await sheetOf(await ledger(month), `2026년 ${Number(month.slice(5))}월`)).getCell('H9').value;
    finishMonth(ctx, '2026-07');
    expect([await balanceIn('2026-06'), await balanceIn('2026-07')]).toEqual([100_000, 400_000]);

    await setPrevBalance(ctx, mgr(), member.user.id, 5_000);
    expect([await balanceIn('2026-06'), await balanceIn('2026-07')]).toEqual([100_000, 400_000]);
    // 같은 달에 다시 고치면 그 달의 값만 바뀐다.
    await setPrevBalance(ctx, mgr(), member.user.id, 7_000);
    expect(countRows(ctx, 'welfare_prev_balances', `user_id = '${member.user.id}'`)).toBe(2);
    finishMonth(ctx, '2026-08');
    expect([await balanceIn('2026-06'), await balanceIn('2026-07'), await balanceIn('2026-08')]).toEqual([100_000, 400_000, 7_000]);
  });
});

describe('ledger: names, department and card numbers from before this was collected', () => {
  const ledgerSheet = async () => {
    closeMonth('2026-06');
    const dto = await get<WelfareLedgerDto>('/welfare/admin/ledger?month=2026-06');
    const sheet = (await readWorkbook(Buffer.from(dto.base64, 'base64'))).getWorksheet('2026년 6월');
    if (!sheet) throw new Error('sheet missing');
    return { dto, sheet };
  };

  test('people without a real name appear under their nickname; accounts without a full number show the suffix', async () => {
    team.ctx.db.prepare('UPDATE users SET name = NULL').run();
    team.ctx.db.prepare('UPDATE welfare_accounts SET card_number_enc = NULL WHERE user_id = ?').run(team.member.user.id);
    team.ctx.db.prepare(`UPDATE teams SET department = ''`).run();

    const { sheet } = await ledgerSheet();

    expect(sheet.getCell('C5').value).toBe('manager_1');
    expect(['C', 'D', 'E', 'F'].map((c) => sheet.getCell(`${c}8`).value)).toEqual([
      '9420-1234-5678-1234', '', '픽셀팀', 'manager_1',
    ]);
    expect(['C', 'F'].map((c) => sheet.getCell(`${c}9`).value)).toEqual(['****-****-****-5678', 'member_1']);
  });

  test('the manager line names the welfare manager, not the team admin; edits show up in the next download', async () => {
    dataOf(
      await call(team.ctx, 'POST', '/teams/mine/welfare-manager', { token: mgr(), body: { userId: team.member.user.id } }),
    );
    dataOf(await call(team.ctx, 'PUT', '/me/profile', { token: team.member.token, body: { nickname: '멤버', name: '이몽룡' } }));
    dataOf(await call(team.ctx, 'PUT', '/teams/mine', { token: mgr(), body: { department: '보안연구소', name: '분석1팀' } }));

    closeMonth('2026-01');
    const dto = await get<WelfareLedgerDto>('/welfare/admin/ledger?month=2026-01', team.member.token);
    const sheet = (await readWorkbook(Buffer.from(dto.base64, 'base64'))).getWorksheet('2026년 1월');

    expect(dto.fileName).toBe('2026년_1월_보안연구소_분석1팀_복리후생비.xlsx');
    expect(sheet?.getCell('C5').value).toBe('이몽룡');
    expect(['D', 'E', 'F'].map((c) => sheet?.getCell(`${c}9`).value)).toEqual(['보안연구소', '분석1팀', '이몽룡']);
  });

  test('a card number that can no longer be decrypted falls back to the suffix instead of failing', async () => {
    team.ctx.db
      .prepare('UPDATE welfare_accounts SET card_number_enc = (SELECT card_number_enc FROM welfare_accounts WHERE user_id = ?) WHERE user_id = ?')
      .run(team.manager.user.id, team.member.user.id);

    const { sheet } = await ledgerSheet();

    // 다른 사람의 암호문을 옮겨 붙여도 그 사람의 번호가 나오지 않는다.
    expect(sheet.getCell('C8').value).toBe('9420-1234-5678-1234');
    expect(sheet.getCell('C9').value).toBe('****-****-****-5678');
  });
});

describe('welfare admin: team 슬랙 bot token', () => {
  const slack = () => get<WelfareSlackDto>('/welfare/admin/slack');
  const put = (botToken = BOT_TOKEN, token = mgr()) =>
    call<WelfareSlackDto>(team.ctx, 'PUT', '/welfare/admin/slack', { token, body: { botToken } });
  const row = () => team.ctx.db.prepare('SELECT * FROM welfare_team_slack WHERE team_id = ?').get(team.teamId);
  const alarmsOn = (token: string) =>
    call(team.ctx, 'PUT', '/welfare/alarms', { token, body: { briefing: true, newItems: true, capture: true } });

  test('the default is the shared server bot', async () => {
    expect(await slack()).toEqual({ mode: 'default', custom: null });
  });

  test('a token is verified with a test DM to the manager before it is stored, encrypted and masked', async () => {
    const res = await put();

    expect(res.status).toBe(200);
    expect(dataOf(res)).toEqual({
      mode: 'custom',
      custom: {
        botName: 'welfare-bot',
        workspace: '픽셀 워크스페이스',
        tokenMasked: 'xoxb-****-9f3a',
        verifiedAt: new Date(team.ctx.clock.now()).toISOString(),
        lastError: null,
      },
    });
    expect(team.ctx.slack.verified).toEqual([
      {
        token: BOT_TOKEN,
        testMessage: { slackId: 'U0000AAAA', text: '✅ Deeri 복리후생비 알림 봇이 연결됐습니다. (픽셀팀)' },
      },
    ]);
    expect(JSON.stringify(res.body)).not.toContain(BOT_TOKEN);
    expect(JSON.stringify(await slack())).not.toContain('secretTAIL');
    expect(JSON.stringify(row())).not.toContain('secretTAIL');
    expect(createSecretBox(TEST_WELFARE_KEY).decrypt(String(row()?.['token_enc']), team.teamId)).toBe(BOT_TOKEN);
  });

  test.each([
    ['INVALID_TOKEN', /유효하지 않습니다/],
    ['MISSING_SCOPE', /chat:write/],
    ['DM_FAILED', /DM을 보낼 수 없습니다/],
    ['UNREACHABLE', /연결하지 못했습니다/],
  ] as const)('%s is WELFARE_SLACK_TOKEN_INVALID with a specific message and stores nothing', async (reason, message) => {
    team.ctx.slack.check = { ok: false, reason };

    const res = await put();

    expect(res.status).toBe(400);
    expect(errorCodeOf(res)).toBe('WELFARE_SLACK_TOKEN_INVALID');
    expect(res.body.success ? '' : res.body.error.message).toMatch(message);
    expect(JSON.stringify(res.body)).not.toContain(BOT_TOKEN);
    expect(await slack()).toEqual({ mode: 'default', custom: null });
  });

  test('a failed replacement leaves the previous token in place', async () => {
    dataOf(await put());
    const before = row();
    team.ctx.slack.check = { ok: false, reason: 'INVALID_TOKEN' };

    expect(errorCodeOf(await put('xoxb-other-token-0000'))).toBe('WELFARE_SLACK_TOKEN_INVALID');

    expect(row()).toEqual(before);
    expect((await slack()).custom?.tokenMasked).toBe('xoxb-****-9f3a');
  });

  test('a successful replacement swaps the token and clears the last error', async () => {
    dataOf(await put());
    team.ctx.db.prepare(`UPDATE welfare_team_slack SET last_error = 'token_revoked'`).run();
    team.ctx.slack.check = { ok: true, botName: 'new-bot', workspace: 'W2' };

    const replaced = dataOf(await put('xoxb-other-token-0000'));

    expect(replaced.custom).toMatchObject({ botName: 'new-bot', tokenMasked: 'xoxb-****-0000', lastError: null });
    expect(countRows(team.ctx, 'welfare_team_slack')).toBe(1);
  });

  test('DELETE returns to the default bot', async () => {
    dataOf(await put());

    const res = await call<WelfareSlackDto>(team.ctx, 'DELETE', '/welfare/admin/slack', { token: mgr() });

    expect(dataOf(res)).toEqual({ mode: 'default', custom: null });
    expect(row()).toBeUndefined();
    expect(dataOf(await call<WelfareSlackDto>(team.ctx, 'DELETE', '/welfare/admin/slack', { token: mgr() })).mode).toBe('default');
  });

  test('welfare DMs go through the team bot once registered; other teams keep the default bot', async () => {
    const other = await createTeamWithAdmin(team.ctx, 'U0000DDDD', 'other_admin', '다른팀');
    await verifyCard(team.ctx, other.admin.token, '4444');
    await setPrevBalance(team.ctx, other.admin.token, other.admin.user.id);
    dataOf(await alarmsOn(team.member.token));
    dataOf(await alarmsOn(other.admin.token));
    dataOf(await put());
    team.ctx.sender.notifications.length = 0;

    await team.ctx.welfare.jobs.briefing();
    await flush();

    expect(team.ctx.slack.sent.map((m) => [m.token, m.slackId])).toEqual([[BOT_TOKEN, 'U0000BBBB']]);
    expect(team.ctx.slack.sent[0]?.text).toContain('법인카드 브리핑');
    expect(team.ctx.sender.notifications.map((n) => n.slackId)).toEqual(['U0000DDDD']);
    expect(dataOf(await call<WelfareSlackDto>(team.ctx, 'GET', '/welfare/admin/slack', { token: other.admin.token })).mode).toBe('default');
  });

  test('an auth error while sending is recorded, shown to the manager, and never falls back to the default bot', async () => {
    dataOf(await alarmsOn(team.member.token));
    dataOf(await put());
    team.ctx.sender.notifications.length = 0;
    team.ctx.slack.sendError = 'token_revoked';

    await team.ctx.welfare.jobs.briefing();
    await flush();

    expect(team.ctx.sender.notifications).toEqual([]);
    expect((await slack()).custom?.lastError).toBe('token_revoked');

    team.ctx.slack.sendError = null;
    await team.ctx.welfare.jobs.briefing();
    await flush();

    expect(team.ctx.slack.sent).toHaveLength(1);
    expect((await slack()).custom?.lastError).toBeNull();
  });

  test('an error about the recipient is not recorded against the token; an unreadable token is', async () => {
    dataOf(await alarmsOn(team.member.token));
    dataOf(await put());
    team.ctx.slack.sendError = 'channel_not_found';
    await team.ctx.welfare.jobs.briefing();
    await flush();
    expect((await slack()).custom?.lastError).toBeNull();

    team.ctx.slack.sendError = null;
    team.ctx.db.prepare(`UPDATE welfare_team_slack SET token_enc = 'v1:broken'`).run();
    await team.ctx.welfare.jobs.briefing();
    await flush();

    expect((await slack()).custom?.lastError).toBe('token_unreadable');
    expect(team.ctx.slack.sent).toEqual([]);
    expect(team.ctx.sender.notifications.filter((n) => n.text.includes('브리핑'))).toEqual([]);
  });

  test('team join notifications keep using the default sender', async () => {
    dataOf(await put());
    team.ctx.sender.notifications.length = 0;

    await signupAndJoin(team.ctx, 'U0000CCCC', 'newcomer_1', team.code, mgr());
    await flush();

    expect(team.ctx.slack.sent).toEqual([]);
    expect(team.ctx.sender.sent.some((m) => m.slackId === 'U0000CCCC')).toBe(true);
  });

  test('deleting the team removes its token', async () => {
    const solo = await createTeamWithAdmin(team.ctx, 'U0000DDDD', 'solo_admin', '혼자팀');
    await verifyCard(team.ctx, solo.admin.token, '4444');
    dataOf(await put(BOT_TOKEN, solo.admin.token));
    expect(countRows(team.ctx, 'welfare_team_slack')).toBe(1);

    dataOf(await call(team.ctx, 'POST', '/teams/mine/leave', { token: solo.admin.token }));

    expect(countRows(team.ctx, 'welfare_team_slack')).toBe(0);
  });
});
