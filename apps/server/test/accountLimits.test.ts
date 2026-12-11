import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import type { SessionResult } from '@deeri/shared';
import { RATE_LIMITS } from '../src/lib/rateLimits.js';
import { call, createTestApp, signupPersonal, type TestContext } from './helpers/testApp.js';

const WRONG = 'not-the-password';
const IP_LIMIT_MESSAGE = '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.';
const LOGIN_CAP_MESSAGE =
  '로그인 시도가 너무 많습니다. 잠시 후 다시 시도하거나 비밀번호를 초기화해 주세요.';

let ctx: TestContext;
let user: SessionResult;

beforeEach(async () => {
  ctx = await createTestApp({ rateLimit: true });
  user = await signupPersonal(ctx, 'U0000AAAA', 'deekee_01');
});
afterEach(async () => {
  await ctx.app.close();
});

describe('per-IP limits on the account routes', () => {
  test('PUT /me/profile', async () => {
    const { max } = RATE_LIMITS.accountProfile;
    const change = () =>
      call(ctx, 'PUT', '/me/profile', { token: user.token, body: { nickname: '이름', name: '홍길동' } });

    const statuses: number[] = [];
    for (let i = 0; i <= max; i += 1) statuses.push((await change()).status);

    expect(statuses.slice(0, max)).toEqual(Array(max).fill(200));
    expect(statuses[max]).toBe(429);
  });

  // 틀린 비밀번호 10번 뒤로는 계정 한도가 먼저 막으므로(해시 계산 없음), IP 한도는 메시지로 구분한다.
  test.each([
    ['PUT', '/me/password', { currentPassword: WRONG, newPassword: 'brand-new-pw-1' }, 'accountPassword'],
    ['POST', '/me/delete', { currentPassword: WRONG }, 'accountDelete'],
  ] as const)('%s %s', async (method, url, body, limitName) => {
    const { max } = RATE_LIMITS[limitName];
    const attempt = () => call(ctx, method, url, { token: user.token, body });

    const messages: (string | undefined)[] = [];
    for (let i = 0; i <= max; i += 1) {
      const res = await attempt();
      messages.push(res.body.success ? undefined : res.body.error.message);
    }

    expect(messages[max - 1]).toBe(LOGIN_CAP_MESSAGE);
    expect(messages[max]).toBe(IP_LIMIT_MESSAGE);
  });
});
