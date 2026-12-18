import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeAll, describe, expect, test } from 'vitest';
import type {
  CollectionLedgerDto,
  CollectionDetailDto,
  AssetTeamDto,
  CollectionListDto,
  SessionResult,
  WeeklyReportMineDto,
  WeeklyReportTeamDto,
  WelfareAdminMembersDto,
  WelfareCaptureDto,
  WelfareCaptureImageDto,
  WelfareCollectStatusDto,
  WelfareLedgerDto,
  WelfareLedgerStatusDto,
  WelfareOverviewDto,
  WelfareTransactionsDto,
} from '@deeri/shared';
import { PNG } from 'pngjs';
import { createCardVault } from '../src/features/welfare/cardVault.js';
import { addDays } from '../src/features/weekly-report/week.js';
import { startOfDay } from '../src/features/welfare/dates.js';
import { createSecretBox } from '../src/features/welfare/secretBox.js';
import { hashPassword } from '../src/lib/crypto.js';
import { FRESH_ACCOUNTS, seededAccounts } from '../scripts/mock/fresh.js';
import { legacySource, MOCK_DATABASE_PATH, mockConfig, MockRefusedError } from '../scripts/mock/env.js';
import { latestLegacyMonth, readLegacy, type LegacyPerson } from '../scripts/mock/legacy.js';
import { MOCK_ACCOUNTS, MOCK_PASSWORD } from '../scripts/mock/plan.js';
import { accountsReport, readyReport, seedReport } from '../scripts/mock/report.js';
import { isEmptyDatabase, makeLedgerReady, seedMock, type MockSeedCounts } from '../scripts/mock/seed.js';
import { seedCollections } from '../scripts/mock/seedCollections.js';
import { statementPng } from '../scripts/mock/statementPng.js';
import {
  call,
  createTestApp,
  dataOf,
  errorCodeOf,
  readWorkbook,
  solidPng,
  teamInvariantViolations,
  TEST_WELFARE_KEY,
  type TestContext,
} from './helpers/testApp.js';
import { HOUR, kst } from './helpers/welfare.js';

/** 목업을 채우는 때: 이번 달 2026-06, 지난달 2026-05, 지지난달 2026-04 */
const MID_MONTH = kst(2026, 6, 2, 10, 0);
const STROKES = { strokes: [[{ x: 0.2, y: 0.5 }, { x: 0.8, y: 0.5 }]] };

let passwordHash: string;
beforeAll(async () => {
  passwordHash = await hashPassword(MOCK_PASSWORD);
});

let ctx: TestContext;
const tempDirs: string[] = [];
afterEach(async () => {
  expect(teamInvariantViolations(ctx.db)).toEqual([]);
  await ctx.app.close();
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

interface SeedSetup {
  start?: number;
  legacy?: LegacyPerson[];
  useLegacyCaptures?: boolean;
  /** npm run mock:fresh: 취합을 하나도 요청하지 않은 상태 */
  fresh?: boolean;
}

async function seeded({ start = MID_MONTH, legacy = [], useLegacyCaptures = true, fresh = false }: SeedSetup = {}): Promise<MockSeedCounts> {
  ctx = await createTestApp({ start });
  const counts = seedMock(ctx.db, {
    now: ctx.clock.now(),
    passwordHash,
    capturesDir: ctx.capturesDir,
    sealCard: createCardVault(createSecretBox(TEST_WELFARE_KEY)).seal,
    legacy,
    useLegacyCaptures,
    ...(fresh && { accounts: FRESH_ACCOUNTS, withCollections: false }),
  });
  if (!fresh) await seedCollections(ctx.db, ctx.clock.now(), TEST_WELFARE_KEY);
  return counts;
}

const login = async (loginId: string): Promise<string> =>
  dataOf(await call<SessionResult>(ctx, 'POST', '/auth/login', { body: { loginId, password: MOCK_PASSWORD } })).token;
const get = async <T>(token: string, url: string) => dataOf(await call<T>(ctx, 'GET', url, { token }));
const count = (sql: string, ...params: string[]): number => Number(ctx.db.prepare(sql).get(...params)?.['n']);

describe('mock seed: scenario states', () => {
  test('fills an empty database once with one team and the listed accounts', async () => {
    ctx = await createTestApp({ start: MID_MONTH });
    expect(isEmptyDatabase(ctx.db)).toBe(true);
    await ctx.app.close();

    const counts = await seeded();

    expect(isEmptyDatabase(ctx.db)).toBe(false);
    expect(counts).toMatchObject({ users: 11, legacyPeople: 0, legacyTransactions: 0, legacyCaptures: 0 });
    expect(count('SELECT COUNT(*) AS n FROM teams')).toBe(1);
    expect(count('SELECT COUNT(*) AS n FROM team_join_requests')).toBe(1);
    expect(count('SELECT COUNT(*) AS n FROM users WHERE team_id IS NOT NULL')).toBe(10);
    expect(count(`SELECT COUNT(*) AS n FROM users WHERE name IS NULL OR name = ''`)).toBe(0);
    expect(ctx.db.prepare('SELECT department, name FROM teams').get()).toMatchObject({ department: '제품본부', name: '목업팀' });
  });

  test('mock_admin manages the team and sees every member in the expected capture and collect state', async () => {
    await seeded();
    const admin = await login('mock_admin');

    const overview = await get<WelfareOverviewDto>(admin, '/welfare/overview');
    const status = await get<WelfareCollectStatusDto>(admin, '/welfare/admin/collect-status');

    expect(overview).toMatchObject({
      accountStatus: 'verified',
      isManager: true,
      balanceReady: true,
      badges: { account: false, transactions: true, capture: true, members: true },
    });
    expect(status.captureMonth).toBe('2026-05');
    expect(status.members.map((m) => [m.nickname, m.accountStatus, m.lastMonthCapture, m.lastError?.reason ?? null])).toEqual([
      ['목업관리', 'verified', 'unsigned', null],
      ['서명완료', 'verified', 'signed', null],
      ['서명전', 'verified', 'unsigned', null],
      ['캡처없음', 'verified', 'none', 'SITE_ERROR'],
      ['잔액미기입', 'verified', 'none', null],
      ['재인증필요', 'blocked', 'signed', 'LOGIN_FAILED'],
      ['미인증', 'none', 'none', null],
      ['다시서명', 'verified', 'unsigned', null],
      ['연차중', 'verified', 'unsigned', null],
      ['새로온', 'verified', 'none', null],
    ]);
    expect(dataOf(await call<{ credit: number }>(ctx, 'GET', '/welfare/admin/credit', { token: admin }))).toEqual({
      monthlyCredit: 300_000,
    });
  });

  test('mock_admin has new items seen today, unconfirmed ones from yesterday that are not new, and two pages of history', async () => {
    await seeded();
    const admin = await login('mock_admin');

    const result = await get<WelfareTransactionsDto>(admin, '/welfare/transactions');

    expect(result.newItems).toHaveLength(4);
    expect(result.items.length).toBeGreaterThanOrEqual(24);
    expect(result.items.every((entry) => entry.date >= '2026-06-01' && entry.date <= '2026-06-02')).toBe(true);
    const dayStart = startOfDay(ctx.clock.now());
    expect(
      count(`SELECT COUNT(*) AS n FROM welfare_transactions WHERE acknowledged_at IS NULL AND first_seen_at < ${dayStart}`),
    ).toBe(2);
    const lastMonth = await get<WelfareTransactionsDto>(admin, '/welfare/transactions?from=2026-05-01&to=2026-05-31');
    expect(lastMonth.items.length).toBeGreaterThanOrEqual(20);
    expect(new Set(result.items.map((entry) => entry.category)).size).toBeGreaterThan(3);
  });

  test.each([
    ['just after midnight', kst(2026, 6, 15, 0, 3)],
    ['on the first day of a month just after midnight', kst(2026, 7, 1, 0, 3)],
    ['in January', kst(2027, 1, 2, 9, 0)],
  ])('the states hold when the seed runs %s', async (_label, start) => {
    await seeded({ start });
    const admin = await login('mock_admin');

    const result = await get<WelfareTransactionsDto>(admin, '/welfare/transactions');
    const overview = await get<WelfareOverviewDto>(admin, '/welfare/overview');
    const status = await get<WelfareCollectStatusDto>(admin, '/welfare/admin/collect-status');

    expect(result.newItems).toHaveLength(4);
    expect(result.items.length).toBeGreaterThanOrEqual(24);
    expect(overview.badges).toMatchObject({ transactions: true, capture: true });
    expect(status.members.map((m) => m.lastMonthCapture)).toEqual([
      'unsigned', 'signed', 'unsigned', 'none', 'none', 'signed', 'none', 'unsigned', 'unsigned', 'none',
    ]);
  });

  test('each member account opens in its own state', async () => {
    await seeded();

    const signedMember = await login('mock_member1');
    expect((await get<WelfareCaptureDto>(signedMember, '/welfare/captures?month=2026-05')).capture).toMatchObject({
      status: 'signed',
    });
    // 지지난달은 서명하지 않은 채 기한이 지났다.
    expect((await get<WelfareCaptureDto>(signedMember, '/welfare/captures?month=2026-04')).capture).toMatchObject({
      status: 'deemed',
      signedAt: null,
    });
    expect(
      errorCodeOf(await call(ctx, 'POST', '/welfare/captures/sign?month=2026-04', { token: signedMember, body: STROKES })),
    ).toBe('WELFARE_CAPTURE_SIGN_CLOSED');
    expect((await get<WelfareOverviewDto>(signedMember, '/welfare/overview')).badges).toMatchObject({
      transactions: false,
      capture: false,
    });

    const unsigned = await login('mock_member2');
    expect(await get<WelfareOverviewDto>(unsigned, '/welfare/overview')).toMatchObject({
      badges: { capture: true },
      captureMonth: '2026-05',
    });
    dataOf(await call(ctx, 'POST', '/welfare/captures/sign?month=2026-05', { token: unsigned, body: STROKES }));

    const noCapture = await login('mock_member3');
    expect(await get<WelfareCaptureDto>(noCapture, '/welfare/captures?month=2026-05')).toMatchObject({
      capture: null,
      collection: null,
    });

    const noBalance = await login('mock_member4');
    expect(await get<WelfareOverviewDto>(noBalance, '/welfare/overview')).toMatchObject({
      accountStatus: 'verified',
      balanceReady: false,
    });
    expect(errorCodeOf(await call(ctx, 'GET', '/welfare/transactions', { token: noBalance }))).toBe('WELFARE_BALANCE_PENDING');

    const blocked = await login('mock_member5');
    expect(await get<WelfareOverviewDto>(blocked, '/welfare/overview')).toMatchObject({
      accountStatus: 'blocked',
      badges: { account: true },
    });

    const unverified = await login('mock_member6');
    expect(await get<WelfareOverviewDto>(unverified, '/welfare/overview')).toMatchObject({
      accountStatus: 'none',
      badges: { account: true },
    });

    const requester = await login('mock_requester');
    expect(errorCodeOf(await call(ctx, 'GET', '/welfare/overview', { token: requester }))).toBe('NOT_IN_TEAM');
  });

  test('card numbers are the synthetic ones from the plan and re-verifying with them keeps the data', async () => {
    await seeded();
    const admin = await login('mock_admin');
    const before = count('SELECT COUNT(*) AS n FROM welfare_transactions');
    const cardNumber = MOCK_ACCOUNTS[0]?.cardNumber ?? '';

    dataOf(
      await call(ctx, 'POST', '/welfare/account/verified', {
        token: admin,
        body: { cardLoginIdMasked: 'mo******', cardNumber },
      }),
    );

    expect(cardNumber).toMatch(/^9420999900001\d{3}$/);
    expect(count('SELECT COUNT(*) AS n FROM welfare_transactions')).toBe(before);
    expect((await get<WelfareCaptureDto>(admin, '/welfare/captures?month=2026-05')).capture).not.toBeNull();
  });
});

describe('mock seed: captures and the ledger gate', () => {
  const ledgerStatus = (token: string, month = '2026-05') =>
    get<WelfareLedgerStatusDto>(token, `/welfare/admin/ledger/status?month=${month}`);
  const ledger = (token: string, month = '2026-05') =>
    call<WelfareLedgerDto>(ctx, 'GET', `/welfare/admin/ledger?month=${month}`, { token });

  test('captures are real images of a plausible size that can be viewed', async () => {
    await seeded();
    const admin = await login('mock_admin');

    const image = await get<WelfareCaptureImageDto>(admin, '/welfare/captures/image?month=2026-05');

    const decoded = PNG.sync.read(Buffer.from(image.base64, 'base64'));
    expect([decoded.width, decoded.height]).toEqual([image.width, image.height]);
    expect(image.width).toBeGreaterThanOrEqual(600);
    expect(image.height).toBeGreaterThanOrEqual(600);
    expect(image).toMatchObject({ status: 'unsigned', signedAt: null });
    // 한 가지 색으로 칠한 그림이 아니다.
    expect(new Set(decoded.data.subarray(0, decoded.width * 4 * 200)).size).toBeGreaterThan(3);
  });

  test('last month is being collected: whoever has no capture is left out, one was asked to sign again', async () => {
    await seeded();
    const admin = await login('mock_admin');

    const status = await ledgerStatus(admin);

    expect(status).toMatchObject({
      ready: false,
      activeMonth: '2026-05',
      collection: { state: 'active', total: 6, signed: 2, deadline: new Date(kst(2026, 6, 4, 3, 0)).toISOString() },
    });
    expect(status.members.map((m) => [m.nickname, m.capture, m.blocking])).toEqual([
      ['목업관리', 'unsigned', true],
      ['서명완료', 'signed', false],
      ['서명전', 'unsigned', true],
      ['캡처없음', 'none', false],
      ['재인증필요', 'signed', false],
      ['다시서명', 'unsigned', true],
      ['연차중', 'unsigned', true],
    ]);
    expect(status.members.filter((m) => m.askedAgain).map((m) => m.nickname)).toEqual(['다시서명']);
    expect(status.excludedNicknames).toEqual(['잔액미기입', '새로온']);
    expect(errorCodeOf(await ledger(admin))).toBe('WELFARE_LEDGER_NOT_READY');
  });

  test('the month before last is past its deadline: a missing capture and a missing signature do not block it', async () => {
    await seeded();
    const admin = await login('mock_admin');

    const status = await ledgerStatus(admin, '2026-04');
    expect(status.ready).toBe(true);
    expect(status.members.map((m) => [m.nickname, m.capture, m.blocking])).toEqual([
      ['목업관리', 'signed', false],
      ['서명완료', 'deemed', false],
      ['서명전', 'signed', false],
      ['캡처없음', 'none', false],
      ['재인증필요', 'signed', false],
      ['연차중', 'deemed', false],
    ]);
    const res = await ledger(admin, '2026-04');

    expect(res.status).toBe(200);
    expect(dataOf(res)).toMatchObject({
      fileName: '2026년_4월_제품본부_목업팀_복리후생비.xlsx',
      includedCount: 5,
      excludedNicknames: ['잔액미기입', '다시서명', '새로온'],
    });
  });

  test('a balance corrected later leaves the earlier ledger alone, and one is negative', async () => {
    await seeded();
    const admin = await login('mock_admin');
    // 지난달 취합의 기한을 넘긴다: 장부는 취합이 끝난 뒤에 받는다.
    ctx.clock.advance(100 * HOUR);
    const balancesIn = async (month: string) => {
      const workbook = await readWorkbook(Buffer.from(dataOf(await ledger(admin, month)).base64, 'base64'));
      const sheet = workbook.worksheets[0];
      const rows = Array.from({ length: 7 }, (_unused, index) => sheet?.getRow(8 + index));
      return new Map(rows.map((row) => [row?.getCell('F').value, row?.getCell('H').value]));
    };
    const usedIn = (loginId: string, month: string) =>
      count(
        `SELECT SUM(t.amount) AS n FROM welfare_transactions t JOIN users u ON u.id = t.user_id
         WHERE u.login_id_lower = ? AND substr(t.date, 1, 7) = ?`,
        loginId,
        month,
      );

    const [april, may] = [await balancesIn('2026-04'), await balancesIn('2026-05')];
    expect([april.get('유서전'), april.get('연부재')]).toEqual([87_500, 55_000]);
    expect([may.get('유서전'), may.get('연부재'), may.get('고다시')]).toEqual([
      87_500 + 300_000 - usedIn('mock_member2', '2026-04'),
      -20_000,
      31_000,
    ]);
    const { members } = await get<WelfareAdminMembersDto>(admin, '/welfare/admin/members');
    const now = new Map(members.map(({ nickname, prevBalance }) => [nickname, prevBalance]));
    expect([now.get('서명전'), now.get('새로온'), now.get('잔액미기입')]).toEqual([40_000, 25_000, null]);
  });

  test('mock:ready leaves only mock_admin\'s signature missing; after signing the collection is over', async () => {
    await seeded();
    const admin = await login('mock_admin');

    const result = makeLedgerReady(ctx.db, { now: ctx.clock.now(), capturesDir: ctx.capturesDir });

    expect(result).toEqual({ signed: 3, adminWaiting: true, month: '2026-05' });
    const waiting = await ledgerStatus(admin);
    expect(waiting.members.filter((m) => m.signStatus === 'pending').map((m) => m.nickname)).toEqual(['목업관리']);
    dataOf(await call(ctx, 'POST', '/welfare/captures/sign?month=2026-05', { token: admin, body: STROKES }));

    expect(await ledgerStatus(admin)).toMatchObject({ collection: { state: 'ended', signed: 6 } });
    expect((await get<WelfareOverviewDto>(admin, '/welfare/overview')).badges.capture).toBe(false);
  });

  test('mock:ready can be repeated and asks again once the deadline has passed', async () => {
    await seeded();
    const admin = await login('mock_admin');
    makeLedgerReady(ctx.db, { now: ctx.clock.now(), capturesDir: ctx.capturesDir });
    ctx.clock.advance(100 * HOUR);
    expect((await get<WelfareCaptureDto>(admin, '/welfare/captures?month=2026-05')).capture).toMatchObject({ status: 'deemed' });

    const again = makeLedgerReady(ctx.db, { now: ctx.clock.now(), capturesDir: ctx.capturesDir });

    expect(again).toMatchObject({ adminWaiting: true });
    expect((await get<WelfareCaptureDto>(admin, '/welfare/captures?month=2026-05')).capture).toMatchObject({ status: 'unsigned' });

    dataOf(await call(ctx, 'POST', '/welfare/captures/sign?month=2026-05', { token: admin, body: STROKES }));
    expect(makeLedgerReady(ctx.db, { now: ctx.clock.now(), capturesDir: ctx.capturesDir })).toMatchObject({
      signed: 0,
      adminWaiting: false,
    });
  });
});

describe('mock seed: assets and weekly reports', () => {
  const asset = (token: string) => get<AssetTeamDto>(token, '/assets/admin/team');
  const weekly = (token: string, week?: string) =>
    get<WeeklyReportTeamDto>(token, `/weekly-report/admin/team${week ? `?week=${week}` : ''}`);
  const statesOf = async (token: string, feature: string) =>
    (await get<CollectionListDto>(token, `/${feature}/admin/collections`)).collections.map(({ scope, state, total, signed }) => [
      scope,
      state,
      `${signed}/${total}`,
    ]);

  test('the last asset collection is past its deadline: two missed it, one changed the list after signing', async () => {
    await seeded();
    const admin = await login('mock_admin');

    expect(await statesOf(admin, 'assets')).toEqual([
      ['', 'ended', '7/9'],
      ['', 'recalled', '0/9'],
      ['', 'ended', '9/9'],
    ]);
    const { members } = await asset(admin);
    expect(members.filter((m) => m.status === 'deemed').map((m) => m.nickname)).toEqual(['서명전', '연차중']);
    expect(members.filter((m) => m.listChanged).map((m) => m.nickname)).toEqual(['서명완료']);
    expect(members.filter((m) => m.status === null).map((m) => m.nickname)).toEqual(['새로온']);
  });

  test.each([
    ['in the middle of a week', kst(2026, 6, 17, 15), '2026-06-15'],
    ['on a Friday evening', kst(2026, 6, 19, 20), '2026-06-15'],
    ['on a Sunday', kst(2026, 6, 21, 12), '2026-06-15'],
    ['on a Monday just after midnight', kst(2026, 6, 22, 0, 10), '2026-06-22'],
  ])("this week's and last week's reports are both open when the seed runs %s", async (_label, start, thisWeek) => {
    await seeded({ start });
    const admin = await login('mock_admin');
    const [lastWeek, twoWeeksAgo, threeWeeksAgo] = [7, 14, 21].map((days) => addDays(thisWeek, -days));

    const states = await statesOf(admin, 'weekly-report');
    // 한 번에 한 주만 취합한다: 진행 중인 것은 이번 주뿐이다.
    expect(states).toHaveLength(5);
    expect(states).toEqual(expect.arrayContaining([
      [thisWeek, 'active', '2/9'],
      [thisWeek, 'recalled', '0/9'],
      [lastWeek, 'ended', '4/9'],
      [twoWeeksAgo, 'ended', '6/9'],
      [threeWeeksAgo, 'ended', '8/9'],
    ]));
    const now = await weekly(admin);
    expect(now.members.filter((m) => m.askedAgain).map((m) => m.nickname)).toEqual(['다시서명']);
    expect(now).toMatchObject({ detailReady: false, finalReady: false });
    expect(await weekly(admin, threeWeeksAgo)).toMatchObject({ finalReady: true });
    const mine = await get<WeeklyReportMineDto>(admin, '/weekly-report/mine');
    expect(mine).toMatchObject({ status: 'pending', awaitedWeek: thisWeek });
    expect(now.activeWeek).toBe(thisWeek);
    // 이번 주에는 넘겨 봐야 하는 양이 있다: 목록은 한 쪽(6줄)보다 길고, 한 업무는 글이 한 쪽보다 길다.
    const lineCounts = mine.entries.map((entry) => entry.now.split('\n').length);
    expect(mine.entries.length).toBeGreaterThan(6);
    expect(Math.max(...lineCounts)).toBeGreaterThanOrEqual(30);
    // 정리 화면에서도 넘겨 보도록, 같은 프로젝트에 다른 사람의 긴 글이 하나 더 있다.
    const longProjects = async (token: string) =>
      (await get<WeeklyReportMineDto>(token, '/weekly-report/mine')).entries
        .filter((entry) => entry.now.split('\n').length >= 30)
        .map((entry) => entry.projectName);
    expect(await longProjects(admin)).toEqual(['출입 관리']);
    expect(await longProjects(await login('mock_member2'))).toEqual(['출입 관리']);
    expect((await get<WeeklyReportMineDto>(admin, `/weekly-report/mine?week=${lastWeek}`)).entries).toHaveLength(2);
  });
});

describe('mock:fresh: nothing has been requested yet', () => {
  const request = <T>(token: string, url: string, body: object = {}) =>
    call<T>(ctx, 'POST', url, { token, body: { deadline: new Date(ctx.clock.now() + 24 * HOUR).toISOString(), ...body } });

  test('there is no collection, no asset and no report; only welfare has its captures', async () => {
    await seeded({ fresh: true });
    const admin = await login('mock_admin');

    for (const table of ['collections', 'asset_items', 'weekly_report_entries']) {
      expect(count(`SELECT COUNT(*) AS n FROM ${table}`)).toBe(0);
    }
    const status = await get<WelfareLedgerStatusDto>(admin, '/welfare/admin/ledger/status?month=2026-05');
    expect(status.collection).toBeNull();
    expect(status.members.map((m) => [m.nickname, m.hasCapture])).toEqual([
      ['목업관리', true],
      ['도토리', true],
      ['밤톨', true],
      ['캡처없음', false],
      ['재인증필요', true],
      ['호두', true],
      ['은행', true],
    ]);
    expect(status.excludedNicknames).toEqual(['잔액미기입', '잣송이']);
  });

  test('each feature can ask for its first collection, and the welfare one can be signed', async () => {
    await seeded({ fresh: true });
    const admin = await login('mock_admin');

    const welfare = dataOf(await request<WelfareLedgerStatusDto>(admin, '/welfare/admin/collections', { month: '2026-05' }));
    expect(welfare.collection).toMatchObject({ state: 'active', total: 6, signed: 0 });
    const assets = dataOf(await request<AssetTeamDto>(admin, '/assets/admin/collections'));
    expect(assets.collection).toMatchObject({ state: 'active', total: 10, signed: 0 });
    const weekly = dataOf(await request<WeeklyReportTeamDto>(admin, '/weekly-report/admin/collections'));
    expect(weekly.week.collection).toMatchObject({ state: 'active', total: 10, signed: 0 });

    const member = await login('mock_member1');
    dataOf(await call(ctx, 'POST', '/welfare/captures/sign?month=2026-05', { token: member, body: STROKES }));
  });

  test('the server recognises which accounts it was filled with', async () => {
    await seeded({ fresh: true });
    expect(seededAccounts(ctx.db)).toBe(FRESH_ACCOUNTS);
    expect(accountsReport(FRESH_ACCOUNTS)).toContain('도토리');
    await ctx.app.close();
    await seeded();
    expect(seededAccounts(ctx.db)).toBe(MOCK_ACCOUNTS);
  });
});

describe('mock seed: data taken from a legacy project folder', () => {
  /** 예전 프로젝트와 같은 모양의 폴더를, 지어낸 값으로 만든다. */
  function legacyFolder(): string {
    const dir = mkdtempSync(join(tmpdir(), 'deeri-legacy-'));
    tempDirs.push(dir);
    const write = (person: string, month: string, items: unknown): void => {
      mkdirSync(join(dir, 'state', person), { recursive: true });
      writeFileSync(join(dir, 'state', person, `${month}.json`), JSON.stringify({ name: person, month, items }));
    };
    const row = (date: string, merchant: string, amount: number, category?: string) => ({
      date,
      approvalNo: '55555555',
      merchant,
      amount,
      bizNo: '1234567890',
      ...(category === undefined ? {} : { category }),
      addr: 'LEGACY-ADDRESS',
      tel: 'LEGACY-TEL',
    });
    write('LEGACY-PERSON-A', '2025-03', [
      row('03.02', 'LEGACY-SHOP-1', 11_000, 'LEGACY-CAT'),
      row('03.28', 'LEGACY-SHOP-2', 22_000, ''),
      row('03.31', 'LEGACY-SHOP-3', 33_000),
    ]);
    write('LEGACY-PERSON-A', '2025-02', [row('02.10', 'LEGACY-SHOP-4', 44_000, 'LEGACY-CAT'), { date: 'bad' }]);
    write('LEGACY-PERSON-A', '2024-11', [row('11.10', 'LEGACY-SHOP-OLD', 99_000)]);
    write('LEGACY-PERSON-B', '2025-03', [row('03.05', 'LEGACY-SHOP-5', 5_500, 'LEGACY-CAT')]);
    mkdirSync(join(dir, 'state', 'LEGACY-PERSON-C'), { recursive: true });
    writeFileSync(join(dir, 'state', 'LEGACY-PERSON-C', '2025-03.json'), '{ not json');
    mkdirSync(join(dir, 'state', 'briefing'), { recursive: true });
    writeFileSync(join(dir, 'state', 'briefing', '2025-03-01.done'), 'x');
    mkdirSync(join(dir, 'captures', 'LEGACY-PERSON-A'), { recursive: true });
    writeFileSync(join(dir, 'captures', 'LEGACY-PERSON-A', '2025-02.png'), solidPng(640, 700));
    mkdirSync(join(dir, 'captures', 'LEGACY-PERSON-B'), { recursive: true });
    writeFileSync(join(dir, 'captures', 'LEGACY-PERSON-B', '2025-02.png'), 'not a png');
    // 읽으면 안 되는 파일: 읽으려 들면 JSON 오류가 난다.
    writeFileSync(join(dir, 'config.json'), '{ LEGACY-SECRET');
    return dir;
  }

  test('reads people with their monthly items and capture files, skipping what does not fit', () => {
    const people = readLegacy(legacyFolder());

    expect(people).toHaveLength(2);
    expect([...(people[0]?.months.keys() ?? [])].sort()).toEqual(['2024-11', '2025-02', '2025-03']);
    expect(people[0]?.months.get('2025-03')).toEqual([
      { day: 2, merchant: 'LEGACY-SHOP-1', amount: 11_000, category: 'LEGACY-CAT' },
      { day: 28, merchant: 'LEGACY-SHOP-2', amount: 22_000, category: null },
      { day: 31, merchant: 'LEGACY-SHOP-3', amount: 33_000, category: null },
    ]);
    expect(people[0]?.months.get('2025-02')).toHaveLength(1);
    expect([...(people[0]?.captures.keys() ?? [])]).toEqual(['2025-02']);
    expect(latestLegacyMonth(people)).toBe('2025-03');
  });

  test('a missing folder gives no people', () => {
    expect(readLegacy(join(tmpdir(), 'deeri-legacy-does-not-exist'))).toEqual([]);
    expect(latestLegacyMonth([])).toBeNull();
  });

  test('legacy items land in the current and previous months and the scenario states stay on top', async () => {
    const counts = await seeded({ legacy: readLegacy(legacyFolder()) });
    const admin = await login('mock_admin');

    // 가장 최근 달(2025-03)이 이번 달(2026-06)로, 그 전 달이 지난달로 온다. 세 달 밖의 것은 버린다.
    expect(counts).toMatchObject({ legacyPeople: 2, legacyTransactions: 5, legacyCaptures: 1 });
    const rows = ctx.db
      .prepare(`SELECT date, merchant, amount, category FROM welfare_transactions WHERE merchant LIKE 'LEGACY-%' ORDER BY merchant`)
      .all();
    expect(rows.map((r) => [r['date'], r['merchant'], r['amount'], r['category']])).toEqual([
      ['2026-06-02', 'LEGACY-SHOP-1', 11_000, 'LEGACY-CAT'],
      // 이번 달은 오늘(2일)을 넘지 않는다.
      ['2026-06-02', 'LEGACY-SHOP-2', 22_000, null],
      ['2026-06-02', 'LEGACY-SHOP-3', 33_000, null],
      ['2026-05-10', 'LEGACY-SHOP-4', 44_000, 'LEGACY-CAT'],
      ['2026-06-02', 'LEGACY-SHOP-5', 5_500, 'LEGACY-CAT'],
    ]);
    const result = await get<WelfareTransactionsDto>(admin, '/welfare/transactions');
    expect(result.newItems).toHaveLength(4);
    expect(result.items.length).toBeGreaterThanOrEqual(24);
    const status = await get<WelfareCollectStatusDto>(admin, '/welfare/admin/collect-status');
    expect(status.members.map((m) => m.lastMonthCapture)).toEqual([
      'unsigned', 'signed', 'unsigned', 'none', 'none', 'signed', 'none', 'unsigned', 'unsigned', 'none',
    ]);
    // 관리자의 지난달 캡처는 예전 그림(640x700) 그대로다.
    expect(await get<WelfareCaptureImageDto>(admin, '/welfare/captures/image?month=2026-05')).toMatchObject({
      width: 640,
      height: 700,
    });
  });

  test('only merchant, date, amount and category are taken: no names, approval numbers, addresses or card numbers', async () => {
    await seeded({ legacy: readLegacy(legacyFolder()) });

    const dump = JSON.stringify([
      ctx.db.prepare('SELECT * FROM users').all(),
      ctx.db.prepare('SELECT * FROM teams').all(),
      ctx.db.prepare('SELECT * FROM welfare_accounts').all(),
      ctx.db.prepare('SELECT user_id, approval_no, date, amount FROM welfare_transactions').all(),
      ctx.db.prepare('SELECT * FROM welfare_captures').all(),
    ]);

    for (const leaked of ['LEGACY-PERSON', '55555555', '1234567890', 'LEGACY-ADDRESS', 'LEGACY-TEL', 'LEGACY-SECRET']) {
      expect(dump.includes(leaked)).toBe(false);
    }
    expect(count(`SELECT COUNT(*) AS n FROM welfare_accounts WHERE card_suffix NOT GLOB '100[1-9]'`)).toBe(0);
  });

  test('legacy capture images can be left out', async () => {
    const counts = await seeded({ legacy: readLegacy(legacyFolder()), useLegacyCaptures: false });
    const admin = await login('mock_admin');

    expect(counts.legacyCaptures).toBe(0);
    expect((await get<WelfareCaptureImageDto>(admin, '/welfare/captures/image?month=2026-05')).width).toBe(900);
  });
});

describe('mock environment', () => {
  test('uses its own port and database on loopback with the dev sender, whatever the surrounding env says', () => {
    const config = mockConfig({
      PORT: '8787',
      HOST: '0.0.0.0',
      DATABASE_PATH: './data/deeri.sqlite',
      SLACK_BOT_TOKEN: 'xoxb-should-be-ignored',
      WELFARE_SECRET_KEY: 'ignored',
    });

    expect(config).toMatchObject({
      nodeEnv: 'development',
      port: 8788,
      host: '127.0.0.1',
      databasePath: MOCK_DATABASE_PATH,
      slackBotToken: undefined,
      devSenderEnabled: true,
      welfareSecretKey: undefined,
    });
    expect(MOCK_DATABASE_PATH).not.toContain('deeri.sqlite');
  });

  test('refuses to run in production', () => {
    expect(() => mockConfig({ NODE_ENV: 'production' })).toThrow(MockRefusedError);
  });

  test('makes mock_admin the operator unless another login id is given', () => {
    expect(mockConfig({}).operatorLoginId).toBe('mock_admin');
    expect(mockConfig({ OPERATOR_LOGIN_ID: '  ' }).operatorLoginId).toBe('mock_admin');
    expect(mockConfig({ OPERATOR_LOGIN_ID: 'Mock_Member1' }).operatorLoginId).toBe('mock_member1');
  });

  test('the legacy folder defaults to a sibling of the repo and can be overridden or switched off', () => {
    const root = join(tmpdir(), 'somewhere', 'deeri');
    expect(legacySource({}, root)).toEqual({ dir: join(tmpdir(), 'somewhere', '복리후생비'), useCaptures: true });
    expect(legacySource({ MOCK_LEGACY_DIR: join(tmpdir(), 'other') }, root).dir).toBe(join(tmpdir(), 'other'));
    expect(legacySource({ MOCK_LEGACY_DIR: 'off', MOCK_LEGACY_CAPTURES: '0' }, root)).toEqual({ dir: null, useCaptures: false });
  });

  test('past collections carry an excel the server can read', async () => {
    await seeded();
    const admin = await login('mock_admin');

    for (const feature of ['assets', 'weekly-report']) {
      const root = `/${feature}/admin/collections`;
      const { collections } = await get<CollectionListDto>(admin, root);
      const ended = collections.filter(({ state }) => state === 'ended');
      const details = await Promise.all(ended.map(({ id }) => get<CollectionDetailDto>(admin, `${root}/${id}`)));
      const saved = details.filter(({ ledgers }) => ledgers.includes('main'));
      expect([feature, saved.length]).toEqual([feature, ended.length]);
      expect(saved.length).toBeGreaterThan(0);
      for (const { collection } of saved) {
        expect((await get<CollectionLedgerDto>(admin, `${root}/${collection.id}/ledger/main`)).base64).not.toBe('');
      }
    }
  });

  test('reports list every account with the shared password and only counts for legacy data', async () => {
    const counts = await seeded();

    const accounts = accountsReport();
    expect(accounts).toContain(MOCK_PASSWORD);
    for (const account of MOCK_ACCOUNTS) expect(accounts).toContain(account.loginId);
    expect(seedReport('db', counts)).toContain('synthetic data only');
    expect(seedReport('db', { ...counts, legacyPeople: 3, legacyTransactions: 212, legacyCaptures: 4 })).toContain(
      'imported 212 transactions and 4 capture images for 3 members',
    );
    expect(readyReport({ signed: 2, adminWaiting: true, month: '2026-05' })).toContain('2026-05');
  });

  test('a statement image has one row per item and still draws with none', () => {
    const empty = PNG.sync.read(statementPng([]));
    const many = PNG.sync.read(
      statementPng(Array.from({ length: 30 }, (_unused, i) => ({ date: '2026-05-01', merchant: `가게${i}`, amount: 1_000 + i, category: null }))),
    );

    expect(empty.width).toBe(900);
    expect(many.height).toBeGreaterThan(empty.height);
  });
});
