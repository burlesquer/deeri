import type { MyFeedbackThreadDto, SessionResult } from '@deeri/shared';
import { call, createTestApp, dataOf, signupPersonal, type TestAppOptions, type TestContext } from './testApp.js';

export const DAY = 24 * 60 * 60 * 1000;

export interface OperatorWorld {
  ctx: TestContext;
  /** 운영자. 로그인 아이디의 대소문자가 설정과 다르다 */
  operator: SessionResult;
  member: SessionResult;
  other: SessionResult;
}

export async function createOperatorWorld(options: TestAppOptions = {}): Promise<OperatorWorld> {
  const ctx = await createTestApp({ operatorLoginId: 'boss_1', ...options });
  const operator = await signupPersonal(ctx, 'U0000PPPP', 'Boss_1');
  const member = await signupPersonal(ctx, 'U0000QQQQ', 'member_1');
  const other = await signupPersonal(ctx, 'U0000RRRR', 'member_2');
  return { ctx, operator, member, other };
}

export const noticeBody = (overrides: Record<string, unknown> = {}) => ({
  title: '점검 안내',
  body: '서버 점검이 있습니다.',
  ...overrides,
});

export const sendFeedback = (world: OperatorWorld, token: string, body: unknown = '주차 목록이 불편합니다.', os = 'windows') =>
  call<MyFeedbackThreadDto>(world.ctx, 'POST', '/feedback', { token, body: { body, os } });

/** 의견을 보내고 시계를 한 칸 돌린다. 실패하면 테스트를 깨뜨린다. */
export async function sendFeedbackOk(world: OperatorWorld, token: string, body = '주차 목록이 불편합니다.'): Promise<MyFeedbackThreadDto> {
  const thread = dataOf(await sendFeedback(world, token, body));
  world.ctx.clock.advance(1000);
  return thread;
}

export const rowsOf = (ctx: TestContext, sql: string): Record<string, unknown>[] => ctx.db.prepare(sql).all();
