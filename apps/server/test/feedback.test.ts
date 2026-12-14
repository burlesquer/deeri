import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import {
  OPERATOR_LIMITS,
  type MyFeedbackMessageDeleteDto,
  type MyFeedbackPageDto,
  type MyFeedbackThreadDto,
  type OperatorFeedbackPageDto,
  type OperatorFeedbackThreadDto,
  type SupportOverviewDto,
} from '@deeri/shared';
import { call, createTeamWithAdmin, dataOf, DEPARTMENT, errorCodeOf, PASSWORD } from './helpers/testApp.js';
import { createOperatorWorld, DAY, rowsOf, sendFeedback, sendFeedbackOk, type OperatorWorld } from './helpers/operator.js';

let world: OperatorWorld;
beforeEach(async () => {
  world = await createOperatorWorld();
});
afterEach(async () => {
  await world.ctx.app.close();
});

const HOUR = 60 * 60 * 1000;
const tick = (): void => world.ctx.clock.advance(1000);
const mine = async (token: string, page = 1) =>
  dataOf(await call<MyFeedbackPageDto>(world.ctx, 'GET', `/feedback?page=${page}`, { token }));
const openMine = (token: string, id: string) => call<MyFeedbackThreadDto>(world.ctx, 'GET', `/feedback/${id}`, { token });
const append = (token: string, id: string, body: unknown = '덧붙입니다.') =>
  call<MyFeedbackThreadDto>(world.ctx, 'POST', `/feedback/${id}/messages`, { token, body: { body } });
const removeMessage = (token: string, id: string, messageId: number | undefined) =>
  call<MyFeedbackMessageDeleteDto>(world.ctx, 'DELETE', `/feedback/${id}/messages/${messageId}`, { token });
const overview = async (token: string) =>
  dataOf(await call<SupportOverviewDto>(world.ctx, 'GET', '/support/overview', { token }));
const inbox = async (page = 1) =>
  dataOf(
    await call<OperatorFeedbackPageDto>(world.ctx, 'GET', `/operator/feedback?page=${page}`, { token: world.operator.token }),
  );
const open = (id: string) =>
  call<OperatorFeedbackThreadDto>(world.ctx, 'GET', `/operator/feedback/${id}`, { token: world.operator.token });
const reply = (id: string, body: unknown = '확인했습니다.') =>
  call<OperatorFeedbackThreadDto>(world.ctx, 'POST', `/operator/feedback/${id}/messages`, {
    token: world.operator.token,
    body: { body },
  });

describe('feedback: the sender', () => {
  test('every route needs a login but not a team, and validates the body and the os', async () => {
    const routes: [method: 'GET' | 'POST' | 'DELETE', url: string, body?: unknown][] = [
      ['GET', '/support/overview'],
      ['GET', '/feedback'],
      ['POST', '/feedback', { body: '의견', os: 'macos' }],
      ['GET', '/feedback/x'],
      ['POST', '/feedback/x/messages', { body: '글' }],
      ['DELETE', '/feedback/x'],
      ['DELETE', '/feedback/x/messages/1'],
    ];
    for (const [method, url, body] of routes) {
      const result = await call(world.ctx, method, url, body === undefined ? {} : { body });
      expect([url, result.status]).toEqual([url, 401]);
    }

    const L = OPERATOR_LIMITS;
    const bad = [
      { body: '   ', os: 'windows' },
      { body: 'a'.repeat(L.feedbackBodyMax + 1), os: 'windows' },
      { body: Array.from({ length: L.feedbackBodyLinesMax + 1 }, () => '줄').join('\n'), os: 'windows' },
      { body: '의견', os: 'linux' },
    ];
    for (const body of bad) {
      const result = await call(world.ctx, 'POST', '/feedback', { token: world.member.token, body });
      expect([body, errorCodeOf(result)]).toEqual([body, 'VALIDATION']);
    }
    expect(await mine(world.member.token)).toMatchObject({ items: [], total: 0, unreadCount: 0, page: 1, pageCount: 1 });
  });

  test('a sent feedback is stored with the account and listed for that account only', async () => {
    const sent = dataOf(await sendFeedback(world, world.member.token, '  주차 목록이 불편합니다.  ', 'macos'));
    expect(sent).toMatchObject({ os: 'macos', status: 'received' });
    expect(sent.messages.map(({ id: _id, ...rest }) => rest)).toEqual([
      { author: 'user', body: '주차 목록이 불편합니다.', createdAt: new Date(world.ctx.clock.now()).toISOString(), unread: false, deletable: true },
    ]);
    expect(rowsOf(world.ctx, 'SELECT user_id, os FROM feedback')).toEqual([{ user_id: world.member.user.id, os: 'macos' }]);

    const list = await mine(world.member.token);
    expect(list.items).toEqual([
      { id: sent.id, preview: '주차 목록이 불편합니다.', os: 'macos', createdAt: sent.createdAt, status: 'received', messageCount: 1 },
    ]);
    expect((await mine(world.other.token)).items).toEqual([]);
  });

  test('nobody can read, extend or delete another account’s feedback: it looks like it does not exist', async () => {
    const sent = await sendFeedbackOk(world, world.member.token);
    for (const stranger of [world.other.token, world.operator.token]) {
      const attempts = [
        await openMine(stranger, sent.id),
        await append(stranger, sent.id),
        await call(world.ctx, 'DELETE', `/feedback/${sent.id}`, { token: stranger }),
        await removeMessage(stranger, sent.id, sent.messages[0]?.id),
      ];
      expect(attempts.map((result) => [result.status, errorCodeOf(result)])).toEqual([
        [404, 'NOT_FOUND'],
        [404, 'NOT_FOUND'],
        [404, 'NOT_FOUND'],
        [404, 'NOT_FOUND'],
      ]);
    }
    expect(rowsOf(world.ctx, 'SELECT COUNT(*) AS n FROM feedback_messages')).toEqual([{ n: 1 }]);
  });

  test('status and the unread count follow the operator opening and replying, and reading clears them', async () => {
    const sent = await sendFeedbackOk(world, world.member.token, '첫 글');
    const statusOf = async () => (await mine(world.member.token)).items[0]?.status;
    expect(await statusOf()).toBe('received');

    dataOf(await open(sent.id));
    expect(await statusOf()).toBe('seen');
    tick();
    dataOf(await reply(sent.id, ' 어느 화면인가요? '));
    expect([await statusOf(), (await mine(world.member.token)).unreadCount]).toEqual(['new-reply', 1]);
    expect(await overview(world.member.token)).toEqual({ unreadNotices: 0, unreadReplies: 1 });
    expect(await overview(world.other.token)).toEqual({ unreadNotices: 0, unreadReplies: 0 });

    // 여는 응답에는 열기 전의 읽음 상태가 담긴다. 그다음부터는 읽은 것이다.
    const opened = dataOf(await openMine(world.member.token, sent.id));
    expect(opened.status).toBe('new-reply');
    expect(opened.messages.map((message) => [message.author, message.body, message.unread])).toEqual([
      ['user', '첫 글', false],
      ['operator', '어느 화면인가요?', true],
    ]);
    expect([await statusOf(), (await overview(world.member.token)).unreadReplies]).toEqual(['replied', 0]);
    expect(dataOf(await openMine(world.member.token, sent.id)).messages.every((message) => !message.unread)).toBe(true);

    tick();
    const followed = dataOf(await append(world.member.token, sent.id, '주차 관리 화면입니다.'));
    expect(followed.messages.map((message) => message.author)).toEqual(['user', 'operator', 'user']);
    expect(await statusOf()).toBe('replied');
  });

  test('my list is paged with the most recently active thread first', async () => {
    const ids: string[] = [];
    for (let index = 0; index < OPERATOR_LIMITS.myFeedbackPageSize + 1; index += 1) {
      if (index > 0 && index % OPERATOR_LIMITS.feedbackPerHour === 0) world.ctx.clock.advance(HOUR);
      ids.push((await sendFeedbackOk(world, world.member.token, `의견 ${index}`)).id);
    }
    dataOf(await reply(ids[0] ?? ''));
    const first = await mine(world.member.token);
    expect(first.items.map((item) => item.preview).slice(0, 2)).toEqual(['의견 0', '의견 8']);
    expect([first.total, first.unreadCount, first.pageCount, first.pageSize]).toEqual([9, 1, 2, OPERATOR_LIMITS.myFeedbackPageSize]);
    expect((await mine(world.member.token, 9)).items.map((item) => item.preview)).toEqual(['의견 1']);
  });

  test('new feedback and follow-ups share one limit per person per hour and per day', async () => {
    const sent = dataOf(await sendFeedback(world, world.member.token));
    dataOf(await append(world.member.token, sent.id));
    for (let index = 2; index < OPERATOR_LIMITS.feedbackPerHour; index += 1) dataOf(await sendFeedback(world, world.member.token));
    const blocked = await sendFeedback(world, world.member.token);
    expect([blocked.status, errorCodeOf(blocked)]).toEqual([429, 'RATE_LIMITED']);
    expect(errorCodeOf(await append(world.member.token, sent.id))).toBe('RATE_LIMITED');
    // 다른 사람은 따로 센다.
    dataOf(await sendFeedback(world, world.other.token));

    let count = OPERATOR_LIMITS.feedbackPerHour;
    while (count < OPERATOR_LIMITS.feedbackPerDay) {
      world.ctx.clock.advance(HOUR);
      for (let index = 0; index < OPERATOR_LIMITS.feedbackPerHour && count < OPERATOR_LIMITS.feedbackPerDay; index += 1) {
        dataOf(await sendFeedback(world, world.member.token));
        count += 1;
      }
    }
    world.ctx.clock.advance(HOUR);
    expect(errorCodeOf(await sendFeedback(world, world.member.token))).toBe('RATE_LIMITED');
    world.ctx.clock.advance(DAY);
    dataOf(await sendFeedback(world, world.member.token));
  });

  test('feedback sends no Slack message to anyone', async () => {
    const before = world.ctx.sender.notifications.length;
    const sent = await sendFeedbackOk(world, world.member.token);
    dataOf(await reply(sent.id));
    dataOf(await append(world.member.token, sent.id));
    await Promise.resolve();
    expect(world.ctx.sender.notifications).toHaveLength(before);
  });
});

describe('feedback: the operator', () => {
  test('sees who sent it (nickname, name, team) but never the login id, Slack id or user id', async () => {
    const team = await createTeamWithAdmin(world.ctx, 'U0000SSSS', 'teamlead_9', '플랫폼팀');
    const fromTeam = await sendFeedbackOk(world, team.admin.token, '팀이 있는 사람의 글');
    const sent = await sendFeedbackOk(world, world.member.token, '팀이 없는 사람의 글');
    const thread = dataOf(await reply(sent.id));
    const list = await inbox();

    const { id, loginId, nickname, name, slackId } = world.member.user;
    expect(name).not.toBeNull();
    expect(thread.sender).toEqual({ nickname, name, team: null });
    expect(list.items.map((item) => item.sender)).toEqual([
      { nickname, name, team: null },
      { nickname: team.admin.user.nickname, name: team.admin.user.name, team: { department: DEPARTMENT, name: '플랫폼팀' } },
    ]);
    expect(dataOf(await open(fromTeam.id)).sender.team).toEqual({ department: DEPARTMENT, name: '플랫폼팀' });

    expect(Object.keys(list.items[0] ?? {}).sort()).toEqual(['createdAt', 'id', 'messageCount', 'os', 'preview', 'sender', 'status']);
    expect(Object.keys(thread).sort()).toEqual(['createdAt', 'id', 'messages', 'os', 'sender', 'status']);
    expect(Object.keys(thread.sender).sort()).toEqual(['name', 'nickname', 'team']);
    expect(Object.keys(thread.messages[0] ?? {}).sort()).toEqual(['author', 'body', 'createdAt', 'deletable', 'id']);
    const serialized = JSON.stringify([list, thread, dataOf(await open(sent.id)), dataOf(await open(fromTeam.id))]);
    const secrets = [id, slackId, team.admin.user.id, team.admin.user.slackId, 'userId', 'user_id', 'loginId', 'slackId'];
    for (const secret of secrets) expect([secret, serialized.includes(secret)]).toEqual([secret, false]);
    // 테스트 계정은 닉네임이 로그인 아이디와 같다: 로그인 아이디는 값이 아니라 필드가 없는 것으로 확인한다.
    expect(loginId).toBe(nickname);
  });

  test('a sender who has not entered a name comes down with a null name', async () => {
    const sent = await sendFeedbackOk(world, world.member.token);
    world.ctx.db.prepare('UPDATE users SET name = NULL WHERE id = ?').run(world.member.user.id);
    const expected = { nickname: world.member.user.nickname, name: null, team: null };
    expect((await inbox()).items[0]?.sender).toEqual(expected);
    expect(dataOf(await open(sent.id)).sender).toEqual(expected);
  });

  test('status follows opening, replies and follow-ups; each reply is a new message and is logged', async () => {
    const sent = await sendFeedbackOk(world, world.member.token, '첫 글');
    const statusOf = async () => (await inbox()).items[0]?.status;
    expect([await statusOf(), (await inbox()).newCount]).toEqual(['new', 1]);

    expect(dataOf(await open(sent.id))).toMatchObject({ id: sent.id, os: 'windows', status: 'seen' });
    expect([await statusOf(), (await inbox()).newCount]).toEqual(['seen', 0]);

    const replied = dataOf(await reply(sent.id, '어느 화면인가요?'));
    expect(replied.status).toBe('replied');
    tick();
    dataOf(await reply(sent.id, '하나 더 여쭙니다.'));
    expect((await inbox()).items[0]).toMatchObject({ preview: '첫 글', messageCount: 3, status: 'replied' });

    tick();
    dataOf(await append(world.member.token, sent.id, '주차 관리 화면입니다.'));
    expect([await statusOf(), (await inbox()).newCount]).toEqual(['updated', 1]);
    dataOf(await open(sent.id));
    expect(await statusOf()).toBe('seen');

    expect(rowsOf(world.ctx, 'SELECT action, target_id FROM operator_log')).toEqual([
      { action: 'feedback.reply', target_id: sent.id },
      { action: 'feedback.reply', target_id: sent.id },
    ]);
    expect(errorCodeOf(await reply(sent.id, ''))).toBe('VALIDATION');
    expect(errorCodeOf(await reply('nope'))).toBe('NOT_FOUND');
  });

  test('a thread holds a limited number of messages, whoever writes', async () => {
    const sent = await sendFeedbackOk(world, world.member.token);
    for (let count = 1; count < OPERATOR_LIMITS.feedbackMessagesMax; count += 1) dataOf(await reply(sent.id));
    expect(errorCodeOf(await reply(sent.id))).toBe('VALIDATION');
    const blocked = await append(world.member.token, sent.id);
    expect([errorCodeOf(blocked), blocked.body.success ? '' : blocked.body.error.message]).toEqual([
      'VALIDATION',
      expect.stringContaining(String(OPERATOR_LIMITS.feedbackMessagesMax)),
    ]);
  });

  test('the inbox is paged newest first', async () => {
    for (let index = 0; index < OPERATOR_LIMITS.feedbackPageSize + 1; index += 1) {
      await sendFeedbackOk(world, index % 2 ? world.member.token : world.other.token, `의견 ${index}`);
    }
    const first = await inbox();
    expect(first.items.map((item) => item.preview)).toEqual(['의견 4', '의견 3', '의견 2', '의견 1']);
    expect([first.total, first.newCount, first.pageCount]).toEqual([5, 5, 2]);
    expect((await inbox(9)).items.map((item) => item.preview)).toEqual(['의견 0']);
  });
});

describe('feedback: deleting', () => {
  const left = () => rowsOf(world.ctx, 'SELECT id FROM feedback UNION ALL SELECT feedback_id FROM feedback_messages');

  test('the sender deletes a whole thread', async () => {
    const sent = await sendFeedbackOk(world, world.member.token);
    dataOf(await reply(sent.id));
    expect(dataOf(await call(world.ctx, 'DELETE', `/feedback/${sent.id}`, { token: world.member.token }))).toEqual({ ok: true });
    expect(left()).toEqual([]);
    expect(errorCodeOf(await open(sent.id))).toBe('NOT_FOUND');
    expect(errorCodeOf(await call(world.ctx, 'DELETE', `/feedback/${sent.id}`, { token: world.member.token }))).toBe('NOT_FOUND');
  });

  test('the operator deletes a whole thread; it disappears for the sender, and it is logged', async () => {
    const sent = await sendFeedbackOk(world, world.member.token);
    dataOf(await reply(sent.id));
    const removed = await call(world.ctx, 'DELETE', `/operator/feedback/${sent.id}`, { token: world.operator.token });
    expect(dataOf(removed)).toEqual({ ok: true });
    expect(left()).toEqual([]);
    expect((await mine(world.member.token)).items).toEqual([]);
    expect(errorCodeOf(await openMine(world.member.token, sent.id))).toBe('NOT_FOUND');
    expect(rowsOf(world.ctx, 'SELECT action FROM operator_log').at(-1)).toEqual({ action: 'feedback.delete' });
    expect(errorCodeOf(await call(world.ctx, 'DELETE', `/operator/feedback/${sent.id}`, { token: world.operator.token }))).toBe('NOT_FOUND');
  });

  test('the sender deletes one unanswered message of their own; the first remaining message becomes the preview', async () => {
    const sent = await sendFeedbackOk(world, world.member.token, '첫 글');
    const second = dataOf(await append(world.member.token, sent.id, '둘째 글'));
    expect(second.messages.map((message) => message.deletable)).toEqual([true, true]);
    dataOf(await open(sent.id));

    const removed = dataOf(await removeMessage(world.member.token, sent.id, sent.messages[0]?.id));
    expect(removed.thread?.messages.map((message) => [message.body, message.deletable])).toEqual([['둘째 글', true]]);
    expect((await mine(world.member.token)).items).toEqual([
      { id: sent.id, preview: '둘째 글', os: 'windows', createdAt: sent.createdAt, status: 'seen', messageCount: 1 },
    ]);
    expect((await inbox()).items[0]).toMatchObject({ preview: '둘째 글', os: 'windows', status: 'seen', messageCount: 1 });
    expect(dataOf(await open(sent.id)).messages.map((message) => message.body)).toEqual(['둘째 글']);

    // 없는 글, 다른 타래의 글, 숫자가 아닌 글 번호
    const elsewhere = await sendFeedbackOk(world, world.member.token, '다른 의견');
    expect(errorCodeOf(await removeMessage(world.member.token, sent.id, sent.messages[0]?.id))).toBe('NOT_FOUND');
    expect(errorCodeOf(await removeMessage(world.member.token, sent.id, elsewhere.messages[0]?.id))).toBe('NOT_FOUND');
    expect(errorCodeOf(await removeMessage(world.member.token, 'nope', 1))).toBe('NOT_FOUND');
    expect(errorCodeOf(await call(world.ctx, 'DELETE', `/feedback/${sent.id}/messages/abc`, { token: world.member.token }))).toBe('VALIDATION');
    expect(rowsOf(world.ctx, 'SELECT body FROM feedback_messages ORDER BY id')).toEqual([{ body: '둘째 글' }, { body: '다른 의견' }]);
  });

  test('an answered message and the operator’s message cannot be deleted; a later unanswered one can', async () => {
    const sent = await sendFeedbackOk(world, world.member.token, '첫 글');
    const replied = dataOf(await reply(sent.id, '답글'));
    tick();
    const followed = dataOf(await append(world.member.token, sent.id, '덧붙인 글'));
    expect(followed.messages.map((message) => [message.author, message.deletable])).toEqual([
      ['user', false],
      ['operator', false],
      ['user', true],
    ]);

    const answered = await removeMessage(world.member.token, sent.id, sent.messages[0]?.id);
    expect([answered.status, errorCodeOf(answered), answered.body.success ? '' : answered.body.error.message]).toEqual([
      400,
      'VALIDATION',
      '답글이 달린 글은 지울 수 없습니다.',
    ]);
    expect(errorCodeOf(await removeMessage(world.member.token, sent.id, replied.messages[1]?.id))).toBe('VALIDATION');
    expect(rowsOf(world.ctx, 'SELECT COUNT(*) AS n FROM feedback_messages')).toEqual([{ n: 3 }]);

    // 운영자가 아직 보지 않은 덧붙인 글을 지우면 운영자에게는 다시 「답글함」이다.
    expect((await inbox()).items[0]?.status).toBe('updated');
    const removed = dataOf(await removeMessage(world.member.token, sent.id, followed.messages[2]?.id));
    expect(removed.thread?.messages.map((message) => message.body)).toEqual(['첫 글', '답글']);
    expect([(await inbox()).items[0]?.status, (await inbox()).newCount]).toEqual(['replied', 0]);
  });

  test('deleting a message does not mark replies as read, and later replies still show as new', async () => {
    const sent = await sendFeedbackOk(world, world.member.token, '첫 글');
    const followed = dataOf(await append(world.member.token, sent.id, '덧붙인 글'));
    dataOf(await removeMessage(world.member.token, sent.id, followed.messages[1]?.id));
    // 지운 글의 번호가 읽음 표시에 남아 있어도, 그 뒤의 답글은 새 답글이다.
    dataOf(await reply(sent.id, '답글'));
    expect([(await mine(world.member.token)).items[0]?.status, (await overview(world.member.token)).unreadReplies]).toEqual(['new-reply', 1]);
    expect(dataOf(await openMine(world.member.token, sent.id)).messages.map((message) => [message.body, message.unread])).toEqual([
      ['첫 글', false],
      ['답글', true],
    ]);
  });

  test('deleting the only message deletes the thread', async () => {
    const sent = await sendFeedbackOk(world, world.member.token);
    expect(dataOf(await removeMessage(world.member.token, sent.id, sent.messages[0]?.id))).toEqual({ thread: null });
    expect(left()).toEqual([]);
    expect((await mine(world.member.token)).items).toEqual([]);
    expect(errorCodeOf(await open(sent.id))).toBe('NOT_FOUND');
  });

  test('deleting the account deletes its feedback threads and leaves other people’s', async () => {
    await sendFeedbackOk(world, world.member.token, '떠나는 사람의 글');
    const kept = await sendFeedbackOk(world, world.other.token, '남는 글');
    const gone = await call(world.ctx, 'POST', '/me/delete', {
      token: world.member.token,
      body: { currentPassword: PASSWORD },
    });
    expect(gone.status).toBe(200);
    expect(rowsOf(world.ctx, 'SELECT id FROM feedback')).toEqual([{ id: kept.id }]);
    expect(rowsOf(world.ctx, 'SELECT body FROM feedback_messages')).toEqual([{ body: '남는 글' }]);
  });
});
