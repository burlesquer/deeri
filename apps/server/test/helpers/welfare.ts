import type {
  CollectedItem,
  SessionResult,
  WelfareAccountDto,
  WelfareAdminMembersDto,
  WelfareCollectResultDto,
  WelfareLedgerStatusDto,
} from '@deeri/shared';
import {
  call,
  createTeamWithAdmin,
  createTestApp,
  dataOf,
  signupAndJoin,
  solidPng,
  type CallResult,
  type TestAppOptions,
  type TestContext,
} from './testApp.js';

/** 2026-06-15 10:00 KST. 조회 범위는 2025-01-01 ~ 2026-06-15 */
export const MID_JUNE = Date.UTC(2026, 5, 15, 1, 0);
export const HOUR = 60 * 60 * 1000;
export const DAY = 24 * HOUR;

/** KST 시각을 epoch ms로 */
export const kst = (y: number, m: number, d: number, h = 12, min = 0): number =>
  Date.UTC(y, m - 1, d, h - 9, min);

/** DM은 기다리지 않고 보낸다. 보낸 것이 기록될 때까지 한 박자 쉰다. */
export const flush = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

const monthNow = (ctx: TestContext): string =>
  new Date(ctx.clock.now() + 9 * HOUR).toISOString().slice(0, 7);

/** 끝 4자리만 주면 앞 12자리는 같은 값으로 채운 카드번호 */
export const cardNumberOf = (cardSuffix: string, head = '942012345678'): string => `${head}${cardSuffix}`;

/** PC가 인증 성공을 알린다. card는 끝 4자리(앞자리는 채워진다) 또는 16자리 전체 */
export const reportVerified = (ctx: TestContext, token: string, card = '1234') =>
  call<WelfareAccountDto>(ctx, 'POST', '/welfare/account/verified', {
    token,
    body: { cardLoginIdMasked: 'wo*******', cardNumber: card.length === 4 ? cardNumberOf(card) : card },
  });

export const reportFailure = (ctx: TestContext, token: string, reason = 'LOGIN_FAILED', detail?: string) =>
  call<WelfareAccountDto>(ctx, 'POST', '/welfare/collect/failure', {
    token,
    body: { reason, ...(detail === undefined ? {} : { detail }) },
  });

/** PC가 한 달 치 내역을 올린다. */
export const upload = (
  ctx: TestContext,
  token: string,
  items: CollectedItem[],
  month: string = monthNow(ctx),
): Promise<CallResult<WelfareCollectResultDto>> =>
  call<WelfareCollectResultDto>(ctx, 'POST', '/welfare/collect', { token, body: { month, items } });

export const uploadCapture = (ctx: TestContext, token: string, month: string, png: Buffer = solidPng()) =>
  call<{ ok: true }>(ctx, 'POST', '/welfare/collect/capture', {
    token,
    body: { month, pngBase64: png.toString('base64') },
  });

/**
 * 인증을 마치고 이번 달 첫 수집(빈 결과)까지 올린 상태로 만든다.
 * 인증 뒤 그 달의 첫 올리기는 신규로 치지 않으므로, 이 뒤에 올리는 내역부터 신규가 된다.
 */
export async function verifyCard(ctx: TestContext, token: string, cardSuffix = '1234'): Promise<WelfareAccountDto> {
  const account = dataOf(await reportVerified(ctx, token, cardSuffix));
  dataOf(await upload(ctx, token, []));
  return account;
}

export async function setPrevBalance(
  ctx: TestContext,
  managerToken: string,
  userId: string,
  amount = 0,
): Promise<WelfareAdminMembersDto> {
  return dataOf(
    await call<WelfareAdminMembersDto>(
      ctx,
      'PUT',
      `/welfare/admin/members/${userId}/prev-balance`,
      { token: managerToken, body: { amount } },
    ),
  );
}

/** 전월 잔액을 예전부터 기입해 둔 사람으로 만든다: 그 달부터 장부에 들어간다. */
export function balanceSince(ctx: TestContext, userId: string, month = '2025-01'): void {
  ctx.db.prepare('UPDATE welfare_prev_balances SET since_month = ? WHERE user_id = ?').run(month, userId);
}

export interface WelfareTeam {
  ctx: TestContext;
  /** 팀 관리자이자 복후비 관리자. 인증과 전월 잔액 기입까지 마쳤다. 카드 끝 1234 */
  manager: SessionResult;
  /** 팀원. 인증과 전월 잔액 기입까지 마쳤다. 카드 끝 5678 */
  member: SessionResult;
  code: string;
  teamId: string;
}

/** 관리자와 팀원이 모두 복리후생비를 쓸 수 있는 팀 (인증 완료, 전월 잔액 0원을 예전부터 기입) */
export async function createWelfareTeam(
  start: number = MID_JUNE,
  options: Pick<TestAppOptions, 'rateLimit'> = {},
): Promise<WelfareTeam> {
  const ctx = await createTestApp({ start, ...options });
  const { admin: manager, code, team } = await createTeamWithAdmin(ctx, 'U0000AAAA', 'manager_1', '픽셀팀');
  const member = await signupAndJoin(ctx, 'U0000BBBB', 'member_1', code, manager.token);
  await verifyCard(ctx, manager.token);
  await verifyCard(ctx, member.token, '5678');
  await setPrevBalance(ctx, manager.token, manager.user.id);
  await setPrevBalance(ctx, manager.token, member.user.id);
  for (const { user } of [manager, member]) balanceSince(ctx, user.id);
  ctx.sender.notifications.length = 0;
  return { ctx, manager, member, code, teamId: team.id };
}

/** 복후비 관리자가 그 달의 취합을 요청한다. */
export const requestCollection = (ctx: TestContext, managerToken: string, month: string, body: object = {}) =>
  call<WelfareLedgerStatusDto>(ctx, 'POST', '/welfare/admin/collections', { token: managerToken, body: { month, ...body } });

/** 장부를 내려받을 수 있게 그 달이 끝난 때로 옮긴다. */
export function finishMonth(ctx: TestContext, month: string): void {
  // 끝나지 않은 달의 장부는 내려받을 수 없다. 그 달이 막 끝난 때(다음 달 1일 01:00 KST)로 옮긴다.
  const [year, monthNo] = month.split('-').map(Number);
  const monthEnd = kst(year ?? 0, (monthNo ?? 1) + 1, 1, 1);
  if (ctx.clock.now() < monthEnd) ctx.clock.advance(monthEnd - ctx.clock.now());
}

export const countRows = (ctx: TestContext, table: string, where = '1 = 1'): number =>
  Number(ctx.db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`).get()?.['n']);
