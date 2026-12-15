import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeAll, describe, expect, test } from 'vitest';
import type {
  SessionResult,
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
import { startOfDay } from '../src/features/welfare/dates.js';
import { createSecretBox } from '../src/features/welfare/secretBox.js';
import { hashPassword } from '../src/lib/crypto.js';
import { loadClockOffset, offsetClock, saveClockOffset, scenarioStart } from '../scripts/mock/clock.js';
import { legacySource, MOCK_DATABASE_PATH, mockConfig, MockRefusedError } from '../scripts/mock/env.js';
import { latestLegacyMonth, readLegacy, type LegacyPerson } from '../scripts/mock/legacy.js';
import { MOCK_ACCOUNTS, MOCK_PASSWORD } from '../scripts/mock/plan.js';
import { accountsReport, readyReport, seedReport } from '../scripts/mock/report.js';
import { isEmptyDatabase, makeLedgerReady, seedMock, type MockSeedCounts } from '../scripts/mock/seed.js';
import { statementPng } from '../scripts/mock/statementPng.js';
import {
  call,
  createTestApp,
  dataOf,
  errorCodeOf,
  solidPng,
  teamInvariantViolations,
  TEST_WELFARE_KEY,
  type TestContext,
} from './helpers/testApp.js';
import { HOUR, kst } from './helpers/welfare.js';

/**
 * 목업 시계가 시작하는 때(그 달 2일 10:00 KST): 이번 달 2026-06, 지난달 2026-05, 지지난달 2026-04.
 * 5월 캡처가 없는 사람이 장부를 막는 기한(6월 3일 12:00)이 아직 지나지 않았다.
 */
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
}

async function seeded({ start = MID_MONTH, legacy = [], useLegacyCaptures = true }: SeedSetup = {}): Promise<MockSeedCounts> {
  ctx = await createTestApp({ start });
  return seedMock(ctx.db, {
    now: ctx.clock.now(),
    passwordHash,
    capturesDir: ctx.capturesDir,
    sealCard: createCardVault(createSecretBox(TEST_WELFARE_KEY)).seal,
    legacy,
    useLegacyCaptures,
  });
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
    expect(counts).toMatchObject({ users: 8, legacyPeople: 0, legacyTransactions: 0, legacyCaptures: 0 });
    expect(count('SELECT COUNT(*) AS n FROM teams')).toBe(1);
    expect(count('SELECT COUNT(*) AS n FROM team_join_requests')).toBe(1);
    expect(count('SELECT COUNT(*) AS n FROM users WHERE team_id IS NOT NULL')).toBe(7);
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
      ['서명간주', 'verified', 'deemed', null],
      ['캡처없음', 'verified', 'none', 'SITE_ERROR'],
      ['잔액미기입', 'verified', 'none', null],
      ['재인증필요', 'blocked', 'signed', 'LOGIN_FAILED'],
      ['미인증', 'none', 'none', null],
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
      'unsigned', 'signed', 'deemed', 'none', 'none', 'signed', 'none',
    ]);
  });

  test('each member account opens in its own state', async () => {
    await seeded();

    const signedMember = await login('mock_member1');
    expect((await get<WelfareCaptureDto>(signedMember, '/welfare/captures?month=2026-05')).capture).toMatchObject({
      status: 'signed',
    });
    // 지지난달 캡처가 기한 뒤에 늦게 도착했다: 서명할 수 있고 느낌표가 뜬다.
    expect((await get<WelfareCaptureDto>(signedMember, '/welfare/captures?month=2026-04')).capture).toMatchObject({
      status: 'unsigned',
    });
    expect((await get<WelfareOverviewDto>(signedMember, '/welfare/overview')).badges).toMatchObject({
      transactions: false,
      capture: true,
    });

    const deemed = await login('mock_member2');
    expect((await get<WelfareCaptureDto>(deemed, '/welfare/captures?month=2026-05')).capture).toMatchObject({
      status: 'deemed',
      signedAt: null,
    });
    expect((await get<WelfareOverviewDto>(deemed, '/welfare/overview')).badges.capture).toBe(false);
    expect(
      errorCodeOf(await call(ctx, 'POST', '/welfare/captures/sign?month=2026-05', { token: deemed, body: STROKES })),
    ).toBe('WELFARE_CAPTURE_SIGN_CLOSED');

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

  test('last month is held up by mock_member3 (no capture, deadline not reached) and mock_admin (unsigned); excluded and unverified members are not counted', async () => {
    await seeded();
    const admin = await login('mock_admin');

    const status = await ledgerStatus(admin);

    expect(status).toMatchObject({ ready: false, missingDeadline: new Date(kst(2026, 6, 3, 12, 0)).toISOString() });
    expect(status.members.map((m) => [m.nickname, m.capture, m.blocking])).toEqual([
      ['목업관리', 'unsigned', true],
      ['서명완료', 'signed', false],
      ['서명간주', 'deemed', false],
      ['캡처없음', 'none', true],
      ['재인증필요', 'signed', false],
    ]);
    expect(status.excludedNicknames).toEqual(['잔액미기입']);
    expect(errorCodeOf(await ledger(admin))).toBe('WELFARE_LEDGER_NOT_READY');
  });

  test('the month before last is past its missing-capture deadline: a missing and a late capture do not block it', async () => {
    await seeded();
    const admin = await login('mock_admin');

    const status = await ledgerStatus(admin, '2026-04');
    expect(status.ready).toBe(true);
    expect(status.members.map((m) => [m.nickname, m.capture, m.blocking])).toEqual([
      ['목업관리', 'signed', false],
      ['서명완료', 'unsigned', false],
      ['서명간주', 'signed', false],
      ['캡처없음', 'none', false],
      ['재인증필요', 'signed', false],
    ]);
    const res = await ledger(admin, '2026-04');

    expect(res.status).toBe(200);
    expect(dataOf(res)).toMatchObject({
      fileName: '2026년_4월_제품본부_목업팀_복리후생비.xlsx',
      includedCount: 5,
      excludedNicknames: ['잔액미기입'],
    });
  });

  test('mock:ready leaves only mock_admin\'s signature missing; after signing the ledger downloads', async () => {
    await seeded();
    const admin = await login('mock_admin');

    const result = makeLedgerReady(ctx.db, { now: ctx.clock.now(), capturesDir: ctx.capturesDir });

    expect(result).toEqual({ blocker: 'created', adminReissued: true, month: '2026-05' });
    const waiting = await ledgerStatus(admin);
    expect(waiting.ready).toBe(false);
    expect(waiting.members.filter((m) => m.capture !== 'signed' && m.capture !== 'deemed').map((m) => m.nickname)).toEqual([
      '목업관리',
    ]);
    expect(errorCodeOf(await ledger(admin))).toBe('WELFARE_LEDGER_NOT_READY');

    dataOf(await call(ctx, 'POST', '/welfare/captures/sign?month=2026-05', { token: admin, body: STROKES }));

    expect(await ledgerStatus(admin)).toMatchObject({ ready: true });
    expect(dataOf(await ledger(admin))).toMatchObject({ includedCount: 5 });
    expect((await get<WelfareOverviewDto>(admin, '/welfare/overview')).badges.capture).toBe(false);
  });

  test('mock:ready can be repeated and re-opens the admin capture after its window passed', async () => {
    await seeded();
    const admin = await login('mock_admin');
    makeLedgerReady(ctx.db, { now: ctx.clock.now(), capturesDir: ctx.capturesDir });
    ctx.clock.advance(100 * HOUR);
    expect((await get<WelfareCaptureDto>(admin, '/welfare/captures?month=2026-05')).capture).toMatchObject({ status: 'deemed' });

    const again = makeLedgerReady(ctx.db, { now: ctx.clock.now(), capturesDir: ctx.capturesDir });

    expect(again).toMatchObject({ blocker: 'aged', adminReissued: true });
    expect((await get<WelfareCaptureDto>(admin, '/welfare/captures?month=2026-05')).capture).toMatchObject({ status: 'unsigned' });

    dataOf(await call(ctx, 'POST', '/welfare/captures/sign?month=2026-05', { token: admin, body: STROKES }));
    expect(makeLedgerReady(ctx.db, { now: ctx.clock.now(), capturesDir: ctx.capturesDir })).toMatchObject({
      adminReissued: false,
    });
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
      'unsigned', 'signed', 'deemed', 'none', 'none', 'signed', 'none',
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
    expect(count(`SELECT COUNT(*) AS n FROM welfare_accounts WHERE card_suffix NOT GLOB '100[1-6]'`)).toBe(0);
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

  test('reports list every account with the shared password and only counts for legacy data', async () => {
    const counts = await seeded();

    const accounts = accountsReport(MID_MONTH);
    expect(accounts).toContain('2026-06-02 10:00 KST');
    expect(accounts).toContain(MOCK_PASSWORD);
    for (const account of MOCK_ACCOUNTS) expect(accounts).toContain(account.loginId);
    expect(seedReport('db', counts)).toContain('synthetic data only');
    expect(seedReport('db', { ...counts, legacyPeople: 3, legacyTransactions: 212, legacyCaptures: 4 })).toContain(
      'imported 212 transactions and 4 capture images for 3 members',
    );
    expect(readyReport({ blocker: 'created', adminReissued: true, month: '2026-05' })).toContain('2026-05');
  });

  test('the mock clock starts on the 2nd of the current month at 10:00 KST and keeps its offset across restarts', () => {
    const dir = mkdtempSync(join(tmpdir(), 'deeri-mock-clock-'));
    tempDirs.push(dir);
    for (const realNow of [kst(2026, 12, 9, 15, 30), kst(2026, 12, 1, 0, 0), kst(2026, 12, 31, 23, 59)]) {
      expect(scenarioStart(realNow)).toBe(kst(2026, 12, 2, 10, 0));
    }
    expect(scenarioStart(kst(2027, 1, 20, 9, 0))).toBe(kst(2027, 1, 2, 10, 0));

    expect(loadClockOffset(dir)).toBe(0);
    saveClockOffset(join(dir, 'nested'), -604_800_000.4);
    expect(loadClockOffset(join(dir, 'nested'))).toBe(-604_800_000);
    writeFileSync(join(dir, 'clock-offset'), 'garbage');
    expect(loadClockOffset(dir)).toBe(0);

    let real = 1_000;
    const clock = offsetClock(500, () => real);
    expect(clock()).toBe(1_500);
    real += 60;
    expect(clock()).toBe(1_560);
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
