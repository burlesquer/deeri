import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import type { SessionResult, WelfareAccountDto, WelfareOverviewDto } from '@deeri/shared';
import {
  call,
  createTeamWithAdmin,
  createTestApp,
  dataOf,
  errorCodeOf,
  signupAndJoin,
  signupPersonal,
  solidPng,
  teamInvariantViolations,
  type TestContext,
} from './helpers/testApp.js';
import {
  countRows,
  HOUR,
  MID_JUNE,
  reportFailure,
  reportVerified,
  setPrevBalance,
  verifyCard,
} from './helpers/welfare.js';

type Method = 'GET' | 'POST' | 'PUT' | 'DELETE';
type Route = [Method, string, object?];

const SIGN_BODY = { strokes: [[{ x: 0.5, y: 0.5 }]] };
const ALARMS = { briefing: true, newItems: false, capture: false };
const VERIFIED = { cardLoginIdMasked: 'wo*******', cardNumber: '9420123456781234' };
const CAPTURE = { month: '2026-05', pngBase64: solidPng().toString('base64') };

/** 팀원이면 인증 전에도, 잠겨 있어도 쓸 수 있는 라우트 */
const OPEN_ROUTES: Route[] = [
  ['GET', '/welfare/overview'],
  ['GET', '/welfare/account'],
  ['POST', '/welfare/account/verified', VERIFIED],
  ['POST', '/welfare/collect/failure', { reason: 'SITE_ERROR' }],
];
const PLAN: Route = ['GET', '/welfare/collect/plan'];
/** 인증됐고 잠기지 않았으면 쓸 수 있다(전월 잔액과 무관) */
const UPLOAD_ROUTES: Route[] = [
  ['POST', '/welfare/collect', { month: '2026-06', items: [] }],
  ['POST', '/welfare/collect/capture', CAPTURE],
];
/** 인증과 전월 잔액 기입이 끝나야 쓸 수 있는 라우트 (사용내역·알림) */
const USAGE_ROUTES: Route[] = [
  ['GET', '/welfare/transactions'],
  ['POST', '/welfare/transactions/ack'],
  ['GET', '/welfare/summary'],
  ['GET', '/welfare/calendar?month=2026-06'],
  ['GET', '/welfare/captures?month=2026-05'],
  ['GET', '/welfare/captures/image?month=2026-05'],
  ['POST', '/welfare/captures/sign?month=2026-05', SIGN_BODY],
  ['GET', '/welfare/alarms'],
  ['PUT', '/welfare/alarms', ALARMS],
];
const adminRoutes = (userId: string): Route[] => [
  ['GET', '/welfare/admin/members'],
  ['PUT', `/welfare/admin/members/${userId}/prev-balance`, { amount: 0 }],
  ['GET', '/welfare/admin/credit'],
  ['PUT', '/welfare/admin/credit', { monthlyCredit: 300_000 }],
  ['GET', '/welfare/admin/collect-status'],
  ['GET', '/welfare/admin/ledger?month=2026-06'],
  ['GET', '/welfare/admin/slack'],
  ['PUT', '/welfare/admin/slack', { botToken: 'xoxb-1-abcd' }],
  ['DELETE', '/welfare/admin/slack'],
];

let ctx: TestContext;
let manager: SessionResult;
let member: SessionResult;

beforeEach(async () => {
  ctx = await createTestApp({ start: MID_JUNE });
  const created = await createTeamWithAdmin(ctx, 'U0000AAAA', 'manager_1', '픽셀팀');
  manager = created.admin;
  member = await signupAndJoin(ctx, 'U0000BBBB', 'member_1', created.code, manager.token);
});
afterEach(async () => {
  expect(teamInvariantViolations(ctx.db)).toEqual([]);
  await ctx.app.close();
});

const codesFor = async (routes: Route[], token?: string) => {
  const results: (string | null)[][] = [];
  for (const [method, url, body] of routes) {
    const res = await call(ctx, method, url, { ...(token ? { token } : {}), ...(body ? { body } : {}) });
    results.push([`${method} ${url}`, errorCodeOf(res)]);
  }
  return results;
};
const expectAll = (results: (string | null)[][], code: string | null) =>
  expect(results).toEqual(results.map(([route]) => [route, code]));
const overview = async (token: string) =>
  dataOf(await call<WelfareOverviewDto>(ctx, 'GET', '/welfare/overview', { token }));
const account = async (token: string) =>
  dataOf(await call<WelfareAccountDto>(ctx, 'GET', '/welfare/account', { token }));
const block = async (token: string) => {
  for (let i = 0; i < 3; i += 1) dataOf(await reportFailure(ctx, token));
};

describe('welfare access rules', () => {
  test('every route needs a session', async () => {
    const all = [...OPEN_ROUTES, PLAN, ...UPLOAD_ROUTES, ...USAGE_ROUTES, ...adminRoutes(member.user.id)];
    expectAll(await codesFor(all), 'UNAUTHORIZED');
  });

  test('every route needs a team (NOT_IN_TEAM)', async () => {
    const loner = await signupPersonal(ctx, 'U0000CCCC', 'loner_1');
    const all = [...OPEN_ROUTES, PLAN, ...UPLOAD_ROUTES, ...USAGE_ROUTES, ...adminRoutes(member.user.id)];

    expectAll(await codesFor(all, loner.token), 'NOT_IN_TEAM');
    expect(countRows(ctx, 'welfare_accounts') + countRows(ctx, 'welfare_login_failures')).toBe(0);
  });

  test('before card verification only overview, account and the two reports work', async () => {
    expectAll(await codesFor([PLAN, ...UPLOAD_ROUTES, ...USAGE_ROUTES], member.token), 'WELFARE_NOT_VERIFIED');
    expectAll(await codesFor(adminRoutes(member.user.id), member.token), 'WELFARE_NOT_VERIFIED');
    // 복후비 관리자여도 자기 인증 전에는 관리자 메뉴를 쓸 수 없다.
    expectAll(await codesFor(adminRoutes(member.user.id), manager.token), 'WELFARE_NOT_VERIFIED');
    expect(await overview(member.token)).toEqual({
      accountStatus: 'none',
      isManager: false,
      balanceReady: false,
      badges: { account: true, transactions: false, capture: false, members: false },
      captureMonth: null,
    });
    expect(await account(member.token)).toEqual({
      status: 'none',
      loginFailures: 0,
      verified: null,
      lastFailure: null,
    });
    expectAll(await codesFor(OPEN_ROUTES, manager.token), null);
  });

  test('admin routes are FORBIDDEN for a verified member who is not the welfare manager', async () => {
    await verifyCard(ctx, member.token);

    expectAll(await codesFor(adminRoutes(member.user.id), member.token), 'FORBIDDEN');
    expect(countRows(ctx, 'welfare_prev_balances')).toBe(0);
    expect(countRows(ctx, 'welfare_team_credits')).toBe(0);
    expect(countRows(ctx, 'welfare_team_slack')).toBe(0);
  });

  test('the team admin is not the welfare manager once the role is assigned to someone else', async () => {
    await verifyCard(ctx, manager.token);
    await verifyCard(ctx, member.token, '5678');
    dataOf(
      await call(ctx, 'POST', '/teams/mine/welfare-manager', { token: manager.token, body: { userId: member.user.id } }),
    );

    expectAll(await codesFor(adminRoutes(member.user.id), manager.token), 'FORBIDDEN');
    expect((await codesFor([['GET', '/welfare/admin/members']], member.token))[0]?.[1]).toBeNull();
    expect((await overview(member.token)).isManager).toBe(true);
    expect((await overview(manager.token)).isManager).toBe(false);
  });

  test('a verified user is locked out of usage and alarms until their previous balance is entered', async () => {
    await verifyCard(ctx, manager.token);
    await verifyCard(ctx, member.token, '5678');

    expectAll(await codesFor(USAGE_ROUTES, member.token), 'WELFARE_BALANCE_PENDING');
    // 복후비 관리자 자신도 같다. 관리자 메뉴는 잠기지 않는다.
    expectAll(await codesFor(USAGE_ROUTES, manager.token), 'WELFARE_BALANCE_PENDING');
    expect((await codesFor([['GET', '/welfare/admin/members']], manager.token))[0]?.[1]).toBeNull();
    // 수집(계획 조회·올리기)은 잔액과 무관하게 계속된다.
    expectAll(await codesFor([PLAN, ...UPLOAD_ROUTES], member.token), null);
    const pending = await call(ctx, 'GET', '/welfare/summary', { token: member.token });
    expect(pending.status).toBe(403);
    expect(pending.body.success ? '' : pending.body.error.message).toBe(
      '복후비 관리자가 전월 잔액을 입력하면 쓸 수 있습니다.',
    );
    expect(await overview(member.token)).toMatchObject({ accountStatus: 'verified', balanceReady: false });
  });

  test('entering the balance (even 0, even the manager\'s own) unlocks that user only', async () => {
    await verifyCard(ctx, manager.token);
    await verifyCard(ctx, member.token, '5678');
    const unlocked = USAGE_ROUTES.filter(([, url]) => !url.includes('/captures/image') && !url.includes('/sign'));

    await setPrevBalance(ctx, manager.token, manager.user.id, 0);

    expectAll(await codesFor(unlocked, manager.token), null);
    expectAll(await codesFor(USAGE_ROUTES, member.token), 'WELFARE_BALANCE_PENDING');
    expect((await overview(manager.token)).balanceReady).toBe(true);
    expect((await overview(member.token)).balanceReady).toBe(false);

    await setPrevBalance(ctx, manager.token, member.user.id, 12_000);

    expectAll(await codesFor(unlocked, member.token), null);
    // 캡처가 아직 없을 뿐, 잠금은 풀렸다.
    expect(
      errorCodeOf(await call(ctx, 'GET', '/welfare/captures/image?month=2026-05', { token: member.token })),
    ).toBe('WELFARE_CAPTURE_NOT_FOUND');
  });

  test('re-verifying the same card does not reset the entered balance', async () => {
    await verifyCard(ctx, manager.token);
    await setPrevBalance(ctx, manager.token, manager.user.id, 5_000);
    ctx.clock.advance(HOUR);

    dataOf(await reportVerified(ctx, manager.token));

    expect((await overview(manager.token)).balanceReady).toBe(true);
    expect(errorCodeOf(await call(ctx, 'GET', '/welfare/summary', { token: manager.token }))).toBeNull();
  });

  test('overview badges: members flag is for the manager while a verified member lacks a balance', async () => {
    await verifyCard(ctx, manager.token);
    expect((await overview(manager.token)).badges).toMatchObject({ account: false, members: true });

    await setPrevBalance(ctx, manager.token, manager.user.id);
    // 인증하지 않은 팀원은 기입 대상이 아니다.
    expect((await overview(manager.token)).badges.members).toBe(false);

    await verifyCard(ctx, member.token, '5678');
    expect((await overview(manager.token)).badges.members).toBe(true);
    expect((await overview(member.token)).badges.members).toBe(false);

    await setPrevBalance(ctx, manager.token, member.user.id);
    expect((await overview(manager.token)).badges.members).toBe(false);
  });

  test('query and body validation', async () => {
    await verifyCard(ctx, manager.token);
    await setPrevBalance(ctx, manager.token, manager.user.id);
    const bad: Route[] = [
      ['GET', '/welfare/calendar'],
      ['GET', '/welfare/calendar?month=2026-13'],
      ['GET', '/welfare/calendar?month=2026-07'],
      ['GET', '/welfare/calendar?month=2024-12'],
      ['GET', '/welfare/captures?month=2026-07'],
      ['GET', '/welfare/captures/image?month=2024-12'],
      ['POST', '/welfare/captures/sign?month=2026-05', { strokes: [] }],
      ['POST', '/welfare/captures/sign?month=2026-05', { strokes: [[{ x: 1.5, y: 0 }]] }],
      ['GET', '/welfare/transactions?from=2026-06-10&to=2026-06-01'],
      ['GET', '/welfare/transactions?to=2026-06-16'],
      ['GET', '/welfare/transactions?from=2024-12-31'],
      ['GET', '/welfare/transactions?from=2026-02-30'],
      ['GET', '/welfare/transactions?from=June'],
      ['PUT', '/welfare/alarms', { briefing: 'yes', newItems: false, capture: false }],
      ['PUT', '/welfare/alarms', { briefing: true }],
      ['PUT', `/welfare/admin/members/${manager.user.id}/prev-balance`, { amount: -100_000_001 }],
      ['PUT', `/welfare/admin/members/${manager.user.id}/prev-balance`, { amount: 100_000_001 }],
      ['PUT', `/welfare/admin/members/${manager.user.id}/prev-balance`, { amount: 1.5 }],
      ['PUT', '/welfare/admin/credit', { monthlyCredit: 100_000_001 }],
      ['GET', '/welfare/admin/ledger?month=2026-07'],
      ['GET', '/welfare/admin/ledger'],
      ['PUT', '/welfare/admin/slack', { botToken: 'xoxp-not-a-bot-token' }],
      ['POST', '/welfare/account/verified', { cardLoginIdMasked: 'wooriuser', cardNumber: '9420123456781234' }],
      ['POST', '/welfare/account/verified', { cardLoginIdMasked: 'wo***', cardNumber: '942012345678123' }],
      ['POST', '/welfare/account/verified', { cardLoginIdMasked: 'wo***', cardNumber: '9420-1234-5678-1234' }],
      ['POST', '/welfare/account/verified', { cardLoginIdMasked: 'wo***', cardSuffix: '1234' }],
      ['POST', '/welfare/collect/failure', { reason: 'WORKER_UNAVAILABLE' }],
      ['POST', '/welfare/collect/failure', { reason: 'SITE_ERROR', detail: 'x'.repeat(301) }],
      ['POST', '/welfare/collect', { month: '2026-6', items: [] }],
      ['POST', '/welfare/collect', { month: '2026-06', items: [{ approvalNo: 'A', date: '2026-06-01', merchant: 'm', amount: 0, category: null }] }],
      ['POST', '/welfare/collect/capture', { month: '2026-05', pngBase64: 'not base64 !!' }],
    ];

    expectAll(await codesFor(bad, manager.token), 'VALIDATION');
  });
});

describe('blocked accounts (3 consecutive login failures)', () => {
  const BLOCKED_ROUTES = [...UPLOAD_ROUTES, ...USAGE_ROUTES];

  test('a verified user is blocked by the third LOGIN_FAILED and everything but the account closes', async () => {
    await verifyCard(ctx, manager.token);
    await verifyCard(ctx, member.token, '5678');
    await setPrevBalance(ctx, manager.token, member.user.id);

    dataOf(await reportFailure(ctx, member.token));
    const second = dataOf(await reportFailure(ctx, member.token));
    expect(second).toMatchObject({ status: 'verified', loginFailures: 2 });
    expectAll(await codesFor(USAGE_ROUTES.slice(0, 1), member.token), null);

    const third = dataOf(await reportFailure(ctx, member.token));

    expect(third).toMatchObject({ status: 'blocked', loginFailures: 3, lastFailure: null });
    expect(third.verified).toMatchObject({ cardSuffix: '5678' });
    expectAll(await codesFor(BLOCKED_ROUTES, member.token), 'WELFARE_REVERIFY_REQUIRED');
    const res = await call(ctx, 'GET', '/welfare/summary', { token: member.token });
    expect(res.status).toBe(403);
    expect(res.body.success ? '' : res.body.error.message).toBe(
      '우리카드 로그인에 3번 실패했습니다. 계정에서 재인증해 주세요.',
    );
    expect(await overview(member.token)).toEqual({
      accountStatus: 'blocked',
      isManager: false,
      balanceReady: true,
      badges: { account: true, transactions: false, capture: false, members: false },
      captureMonth: null,
    });
    // 계정 조회, 두 가지 알림, 수집 계획은 잠겨 있어도 된다.
    expectAll(await codesFor([...OPEN_ROUTES.slice(0, 2), PLAN], member.token), null);
    // 다른 사람은 영향이 없다.
    expectAll(await codesFor(UPLOAD_ROUTES.slice(0, 1), manager.token), null);
  });

  test('a blocked welfare manager is shut out of the admin routes too, before FORBIDDEN is even considered', async () => {
    await verifyCard(ctx, manager.token);
    await verifyCard(ctx, member.token, '5678');

    await block(manager.token);
    await block(member.token);

    expectAll(await codesFor(adminRoutes(member.user.id), manager.token), 'WELFARE_REVERIFY_REQUIRED');
    expectAll(await codesFor(adminRoutes(member.user.id), member.token), 'WELFARE_REVERIFY_REQUIRED');
  });

  test('only LOGIN_FAILED counts; other failures never block', async () => {
    await verifyCard(ctx, member.token);

    for (const reason of ['SITE_ERROR', 'CARD_NOT_FOUND', 'BROWSER_NOT_FOUND', 'SITE_ERROR', 'SITE_ERROR']) {
      dataOf(await reportFailure(ctx, member.token, reason));
    }

    expect(await account(member.token)).toMatchObject({ status: 'verified', loginFailures: 0 });
  });

  test('a user who never verified can be blocked too, and is told to verify (NOT_VERIFIED comes first)', async () => {
    await block(member.token);

    expect(await account(member.token)).toEqual({
      status: 'blocked',
      loginFailures: 3,
      verified: null,
      lastFailure: null,
    });
    expect(await overview(member.token)).toMatchObject({ accountStatus: 'blocked', badges: { account: true } });
    expectAll(await codesFor([PLAN, ...BLOCKED_ROUTES], member.token), 'WELFARE_NOT_VERIFIED');
  });

  test('a successful verification resets the counter and unblocks', async () => {
    await verifyCard(ctx, manager.token);
    await setPrevBalance(ctx, manager.token, manager.user.id);
    await block(manager.token);

    const verified = dataOf(await reportVerified(ctx, manager.token));

    expect(verified).toMatchObject({ status: 'verified', loginFailures: 0 });
    expectAll(await codesFor(USAGE_ROUTES.slice(0, 4), manager.token), null);
    expect(countRows(ctx, 'welfare_login_failures')).toBe(0);
    // 다시 세기 시작한다.
    dataOf(await reportFailure(ctx, manager.token));
    expect(await account(manager.token)).toMatchObject({ status: 'verified', loginFailures: 1 });
  });

  test('failures before the first verification count, and verifying clears them', async () => {
    dataOf(await reportFailure(ctx, member.token));
    dataOf(await reportFailure(ctx, member.token));
    expect(await account(member.token)).toMatchObject({ status: 'none', loginFailures: 2 });

    dataOf(await reportVerified(ctx, member.token));

    expect(await account(member.token)).toMatchObject({ status: 'verified', loginFailures: 0 });
  });

  test('the counter belongs to the person: leaving the team and making a new one does not reset it', async () => {
    dataOf(await reportFailure(ctx, member.token));
    dataOf(await reportFailure(ctx, member.token));

    dataOf(await call(ctx, 'POST', '/teams/mine/leave', { token: member.token }));
    dataOf(await call(ctx, 'POST', '/teams/create', { token: member.token, body: { department: '테스트본부', name: '새팀' } }));

    expect(await account(member.token)).toMatchObject({ status: 'none', loginFailures: 2 });
    expect(dataOf(await reportFailure(ctx, member.token))).toMatchObject({ status: 'blocked', loginFailures: 3 });
  });
});
