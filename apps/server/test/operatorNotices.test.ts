import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import {
  OPERATOR_LIMITS,
  type NoticeListDto,
  type OperatorNoticeDto,
  type OperatorNoticePageDto,
  type UserDto,
} from '@deeri/shared';
import { loadConfig } from '../src/config.js';
import { call, dataOf, errorCodeOf } from './helpers/testApp.js';
import { createOperatorWorld, DAY, noticeBody, rowsOf, type OperatorWorld } from './helpers/operator.js';

let world: OperatorWorld;
beforeEach(async () => {
  world = await createOperatorWorld();
});
afterEach(async () => {
  await world.ctx.app.close();
});

const create = (token: string, body: unknown = noticeBody()) =>
  call<OperatorNoticeDto>(world.ctx, 'POST', '/operator/notices', { token, body });
const active = async (token: string) => dataOf(await call<NoticeListDto>(world.ctx, 'GET', '/notices', { token }));

describe('operator: who is the operator', () => {
  test('OPERATOR_LOGIN_ID is optional, lower-cased, and must look like a login id', () => {
    const DEV = { ALLOW_DEV_SENDER: '1' };
    expect(loadConfig(DEV).operatorLoginId).toBeUndefined();
    expect(loadConfig({ ...DEV, OPERATOR_LOGIN_ID: ' Boss_1 ' }).operatorLoginId).toBe('boss_1');
    expect(() => loadConfig({ ...DEV, OPERATOR_LOGIN_ID: 'no spaces' })).toThrow(/OPERATOR_LOGIN_ID/);
  });

  test('/me reports the flag for the configured login id only, ignoring case', async () => {
    const me = async (token: string) => dataOf(await call<UserDto>(world.ctx, 'GET', '/me', { token }));
    expect((await me(world.operator.token)).operator).toBe(true);
    expect((await me(world.member.token)).operator).toBe(false);
    expect(world.operator.user.operator).toBe(true);
  });

  test('nobody is the operator when the setting is missing', async () => {
    const plain = await createOperatorWorld({ operatorLoginId: '' });
    expect(plain.operator.user.operator).toBe(false);
    expect(errorCodeOf(await call(plain.ctx, 'GET', '/operator/status', { token: plain.operator.token }))).toBe('FORBIDDEN');
    await plain.ctx.app.close();
  });

  test('every operator route refuses members and anonymous callers', async () => {
    const notice = dataOf(await create(world.operator.token));
    const routes: [method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, body?: unknown][] = [
      ['GET', '/operator/notices'],
      ['POST', '/operator/notices', noticeBody()],
      ['PUT', `/operator/notices/${notice.id}`, noticeBody()],
      ['POST', `/operator/notices/${notice.id}/withdraw`],
      ['GET', '/operator/feedback'],
      ['DELETE', `/operator/notices/${notice.id}`],
      ['GET', '/operator/feedback/x'],
      ['POST', '/operator/feedback/x/messages', { body: '네' }],
      ['DELETE', '/operator/feedback/x'],
      ['DELETE', '/operator/feedback/x/messages/1'],
      ['GET', '/operator/status'],
      ['GET', '/operator/teams'],
      ['GET', '/operator/teams/x/members'],
    ];
    for (const [method, url, body] of routes) {
      const options = body === undefined ? {} : { body };
      expect([url, (await call(world.ctx, method, url, options)).status]).toEqual([url, 401]);
      const asMember = await call(world.ctx, method, url, { ...options, token: world.member.token });
      expect([url, errorCodeOf(asMember)]).toEqual([url, 'FORBIDDEN']);
    }
    expect(rowsOf(world.ctx, 'SELECT id FROM notices')).toHaveLength(1);
  });
});

describe('notices: operator side', () => {
  test('validates the title and the body', async () => {
    const L = OPERATOR_LIMITS;
    const bad = [
      noticeBody({ body: '  ' }),
      noticeBody({ title: '  ' }),
      noticeBody({ title: 'a'.repeat(L.noticeTitleMax + 1) }),
      noticeBody({ title: '두\n줄' }),
      // 0.1.13의 운영 화면은 제목 없이 보낸다: 받지 않는다.
      { body: '제목 없는 공지' },
      noticeBody({ body: 'a'.repeat(L.noticeBodyMax + 1) }),
      noticeBody({ body: Array.from({ length: L.noticeBodyLinesMax + 1 }, () => '줄').join('\n') }),
      {},
    ];
    for (const body of bad) expect([body, errorCodeOf(await create(world.operator.token, body))]).toEqual([body, 'VALIDATION']);
    const saved = dataOf(await create(world.operator.token, noticeBody({ title: ` ${'a'.repeat(L.noticeTitleMax)} `, body: 'a'.repeat(L.noticeBodyMax) })));
    expect([saved.status, saved.title]).toEqual(['active', 'a'.repeat(L.noticeTitleMax)]);
  });

  test('a notice is active until it is withdrawn, and the list is paged newest first', async () => {
    const live = dataOf(await create(world.operator.token));
    world.ctx.clock.advance(1000);
    const later = dataOf(await create(world.operator.token, noticeBody({ body: '둘째', startsOn: '2030-01-01' })));
    expect([live.status, later.status]).toEqual(['active', 'active']);
    expect(later).not.toHaveProperty('startsOn');

    const down = dataOf(
      await call<OperatorNoticeDto>(world.ctx, 'POST', `/operator/notices/${live.id}/withdraw`, { token: world.operator.token }),
    );
    expect(down.status).toBe('withdrawn');
    expect(down.withdrawnAt).not.toBeNull();
    const again = await call(world.ctx, 'POST', `/operator/notices/${live.id}/withdraw`, { token: world.operator.token });
    expect(errorCodeOf(again)).toBe('VALIDATION');

    const page = dataOf(
      await call<OperatorNoticePageDto>(world.ctx, 'GET', '/operator/notices?page=9', { token: world.operator.token }),
    );
    expect(page.items.map((item) => [item.id, item.status])).toEqual([
      [later.id, 'active'],
      [live.id, 'withdrawn'],
    ]);
    expect([page.total, page.page, page.pageCount, page.pageSize]).toEqual([2, 1, 1, OPERATOR_LIMITS.noticesPageSize]);
  });

  test('a withdrawn notice cannot be edited or published again: it can only be deleted', async () => {
    const notice = dataOf(await create(world.operator.token));
    await call(world.ctx, 'POST', `/operator/notices/${notice.id}/withdraw`, { token: world.operator.token });

    const edited = await call(world.ctx, 'PUT', `/operator/notices/${notice.id}`, {
      token: world.operator.token,
      body: noticeBody({ body: '다시 알립니다.' }),
    });
    expect([edited.status, errorCodeOf(edited)]).toEqual([400, 'VALIDATION']);
    expect(rowsOf(world.ctx, 'SELECT body, withdrawn_at IS NULL AS live FROM notices')).toEqual([
      { body: noticeBody().body, live: 0 },
    ]);
    expect((await active(world.member.token)).items).toEqual([]);

    const missing = await call(world.ctx, 'PUT', '/operator/notices/nope', { token: world.operator.token, body: noticeBody() });
    expect([missing.status, errorCodeOf(missing)]).toEqual([404, 'NOT_FOUND']);
  });

  test('editing a live notice keeps it read, and every change is appended to the operator log', async () => {
    const notice = dataOf(await create(world.operator.token));
    await call(world.ctx, 'POST', '/notices/seen', { token: world.member.token });
    await call(world.ctx, 'PUT', `/operator/notices/${notice.id}`, {
      token: world.operator.token,
      body: noticeBody({ title: '새 제목', body: '고침' }),
    });
    expect((await active(world.member.token)).items.map((item) => [item.title, item.body, item.unread])).toEqual([
      ['새 제목', '고침', false],
    ]);
    await call(world.ctx, 'POST', `/operator/notices/${notice.id}/withdraw`, { token: world.operator.token });
    expect(rowsOf(world.ctx, 'SELECT action, target_id FROM operator_log ORDER BY id')).toEqual([
      { action: 'notice.create', target_id: notice.id },
      { action: 'notice.update', target_id: notice.id },
      { action: 'notice.withdraw', target_id: notice.id },
    ]);
  });
});

describe('notices: deleting', () => {
  const remove = (id: string) => call(world.ctx, 'DELETE', `/operator/notices/${id}`, { token: world.operator.token });

  test('only a withdrawn notice can be deleted; a live one must be withdrawn first', async () => {
    const live = dataOf(await create(world.operator.token));
    const kept = dataOf(await create(world.operator.token));
    await call(world.ctx, 'POST', '/notices/seen', { token: world.member.token });
    const refused = await remove(live.id);
    expect([errorCodeOf(refused), refused.body.success ? '' : refused.body.error.message]).toEqual([
      'VALIDATION',
      '사용자에게 보이고 있습니다. 삭제하려면 먼저 내려야 합니다.',
    ]);

    await call(world.ctx, 'POST', `/operator/notices/${live.id}/withdraw`, { token: world.operator.token });
    expect(dataOf(await remove(live.id))).toEqual({ ok: true });

    expect(rowsOf(world.ctx, 'SELECT id FROM notices')).toEqual([{ id: kept.id }]);
    expect(rowsOf(world.ctx, 'SELECT notice_id FROM notice_reads WHERE notice_id <> ?'.replace('?', `'${kept.id}'`))).toEqual([]);
    expect(rowsOf(world.ctx, `SELECT target_id FROM operator_log WHERE action = 'notice.delete' ORDER BY id`)).toEqual([
      { target_id: live.id },
    ]);
    expect(errorCodeOf(await remove(live.id))).toBe('NOT_FOUND');
  });
});

describe('notices: member side', () => {
  test('needs a login but not a team', async () => {
    expect((await call(world.ctx, 'GET', '/notices')).status).toBe(401);
    expect((await call(world.ctx, 'POST', '/notices/seen')).status).toBe(401);
    expect(await active(world.member.token)).toEqual({ items: [], unreadCount: 0 });
  });

  test('shows notices that are not withdrawn, newest first, capped, however old they are', async () => {
    const first = dataOf(await create(world.operator.token, noticeBody({ body: '내릴 공지' })));
    for (let index = 0; index < OPERATOR_LIMITS.noticesActiveMax + 1; index += 1) {
      world.ctx.clock.advance(1000);
      await create(world.operator.token, noticeBody({ body: `공지 ${index}` }));
    }
    await call(world.ctx, 'POST', `/operator/notices/${first.id}/withdraw`, { token: world.operator.token });
    world.ctx.clock.advance(20 * DAY);
    const list = await active(world.member.token);
    expect(list.items).toHaveLength(OPERATOR_LIMITS.noticesActiveMax);
    expect(list.items[0]).toEqual({
      id: expect.any(String),
      title: '점검 안내',
      body: `공지 ${OPERATOR_LIMITS.noticesActiveMax}`,
      publishedAt: new Date(world.ctx.clock.now() - 20 * DAY).toISOString(),
      unread: true,
    });
    expect(list.items.map((item) => item.body)).not.toContain('내릴 공지');
  });

  test('opening one notice marks only that one as read, for that person only', async () => {
    const seen = (token: string, id: string) => call(world.ctx, 'POST', `/notices/${id}/seen`, { token });
    const first = dataOf(await create(world.operator.token, noticeBody({ body: '첫째' })));
    world.ctx.clock.advance(1000);
    const second = dataOf(await create(world.operator.token, noticeBody({ body: '둘째' })));
    expect((await active(world.member.token)).unreadCount).toBe(2);

    expect(dataOf(await seen(world.member.token, first.id))).toEqual({ ok: true });
    const list = await active(world.member.token);
    expect([list.unreadCount, list.items.map((item) => [item.body, item.unread])]).toEqual([
      1,
      [
        ['둘째', true],
        ['첫째', false],
      ],
    ]);
    const overview = dataOf(await call<{ unreadNotices: number }>(world.ctx, 'GET', '/support/overview', { token: world.member.token }));
    expect(overview.unreadNotices).toBe(1);
    expect((await active(world.other.token)).unreadCount).toBe(2);
    // 다시 눌러도 그대로다.
    expect(dataOf(await seen(world.member.token, first.id))).toEqual({ ok: true });
    expect((await active(world.member.token)).unreadCount).toBe(1);

    expect((await call(world.ctx, 'POST', `/notices/${second.id}/seen`)).status).toBe(401);
    const missing = await seen(world.member.token, 'nope');
    expect([missing.status, errorCodeOf(missing)]).toEqual([404, 'NOT_FOUND']);
    await call(world.ctx, 'POST', `/operator/notices/${second.id}/withdraw`, { token: world.operator.token });
    expect(errorCodeOf(await seen(world.member.token, second.id))).toBe('NOT_FOUND');
    expect(rowsOf(world.ctx, `SELECT notice_id FROM notice_reads WHERE user_id = '${world.member.user.id}'`)).toEqual([
      { notice_id: first.id },
    ]);
  });

  test('the date of a notice is when it was written, and moves when it is edited', async () => {
    const at = (): string => new Date(world.ctx.clock.now()).toISOString();
    const notice = dataOf(await create(world.operator.token));
    const written = at();
    expect((await active(world.member.token)).items[0]?.publishedAt).toBe(written);

    world.ctx.clock.advance(DAY);
    await call(world.ctx, 'PUT', `/operator/notices/${notice.id}`, { token: world.operator.token, body: noticeBody() });
    expect((await active(world.member.token)).items[0]?.publishedAt).toBe(at());
    expect(at()).not.toBe(written);
  });

  test('read state is per person, and the operator starts with their own notice read', async () => {
    await create(world.operator.token);
    expect((await active(world.operator.token)).unreadCount).toBe(0);
    expect((await active(world.member.token)).unreadCount).toBe(1);

    expect(dataOf(await call(world.ctx, 'POST', '/notices/seen', { token: world.member.token }))).toEqual({ ok: true });
    expect((await active(world.member.token)).items.map((item) => item.unread)).toEqual([false]);
    expect((await active(world.other.token)).unreadCount).toBe(1);

    world.ctx.clock.advance(1000);
    await create(world.operator.token, noticeBody({ body: '둘째' }));
    expect((await active(world.member.token)).items.map((item) => [item.body, item.unread])).toEqual([
      ['둘째', true],
      ['서버 점검이 있습니다.', false],
    ]);
  });
});
