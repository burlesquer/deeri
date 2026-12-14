import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import type {
  MyFeedbackPageDto,
  MyFeedbackThreadDto,
  OperatorFeedbackMessageDeleteDto,
  OperatorFeedbackPageDto,
  OperatorFeedbackThreadDto,
  SupportOverviewDto,
} from '@deeri/shared';
import { call, dataOf, errorCodeOf, type CallResult } from './helpers/testApp.js';
import { createOperatorWorld, rowsOf, sendFeedbackOk, type OperatorWorld } from './helpers/operator.js';

let world: OperatorWorld;
beforeEach(async () => {
  world = await createOperatorWorld();
});
afterEach(async () => {
  await world.ctx.app.close();
});

const tick = (): void => world.ctx.clock.advance(1000);
const asOperator = () => ({ token: world.operator.token });
const reply = async (id: string, body = '확인했습니다.') => {
  const thread = dataOf(
    await call<OperatorFeedbackThreadDto>(world.ctx, 'POST', `/operator/feedback/${id}/messages`, { ...asOperator(), body: { body } }),
  );
  tick();
  return thread;
};
const remove = (id: string, messageId: number | undefined, token = world.operator.token) =>
  call<OperatorFeedbackMessageDeleteDto>(world.ctx, 'DELETE', `/operator/feedback/${id}/messages/${messageId}`, { token });
const messageOf = (response: CallResult<unknown>): string => (response.body.success ? '' : response.body.error.message);
const inboxStatus = async () =>
  dataOf(await call<OperatorFeedbackPageDto>(world.ctx, 'GET', '/operator/feedback', asOperator())).items[0]?.status;
const myStatus = async () =>
  dataOf(await call<MyFeedbackPageDto>(world.ctx, 'GET', '/feedback', { token: world.member.token })).items[0]?.status;
const unreadReplies = async () =>
  dataOf(await call<SupportOverviewDto>(world.ctx, 'GET', '/support/overview', { token: world.member.token })).unreadReplies;
const openMine = async (id: string) =>
  dataOf(await call<MyFeedbackThreadDto>(world.ctx, 'GET', `/feedback/${id}`, { token: world.member.token }));
const append = async (id: string, body = '덧붙입니다.') => {
  const thread = dataOf(
    await call<MyFeedbackThreadDto>(world.ctx, 'POST', `/feedback/${id}/messages`, { token: world.member.token, body: { body } }),
  );
  tick();
  return thread;
};

describe('feedback: the operator deletes one reply', () => {
  test('a reply of their own is deleted, the thread stays, and it is logged', async () => {
    const sent = await sendFeedbackOk(world, world.member.token, '첫 글');
    const replied = await reply(sent.id, '답글');
    expect(replied.messages.map((message) => [message.author, message.deletable])).toEqual([
      ['user', false],
      ['operator', true],
    ]);

    const { thread } = dataOf(await remove(sent.id, replied.messages[1]?.id));
    expect(thread).toMatchObject({ id: sent.id, status: 'seen' });
    expect(thread.messages.map((message) => [message.body, message.deletable])).toEqual([['첫 글', false]]);
    expect(await inboxStatus()).toBe('seen');
    expect(rowsOf(world.ctx, 'SELECT action, target_id FROM operator_log ORDER BY id')).toEqual([
      { action: 'feedback.reply', target_id: sent.id },
      { action: 'feedback.message-delete', target_id: sent.id },
    ]);
  });

  test('a reply the sender has already written after can still be deleted; everything is worked out again from what is left', async () => {
    const sent = await sendFeedbackOk(world, world.member.token, '첫 글');
    const replied = await reply(sent.id, '답글');
    const followed = await append(sent.id, '덧붙인 글');
    expect(followed.messages.map((message) => message.deletable)).toEqual([false, false, true]);
    expect(await inboxStatus()).toBe('updated');

    const { thread } = dataOf(await remove(sent.id, replied.messages[1]?.id));
    expect(thread.messages.map((message) => [message.author, message.body, message.deletable])).toEqual([
      ['user', '첫 글', false],
      ['user', '덧붙인 글', false],
    ]);
    // 운영자가 아직 열어 보지 않은 덧붙인 글은 그대로 새 글이다.
    expect([thread.status, await inboxStatus()]).toEqual(['updated', 'updated']);
    // 답글이 하나도 남지 않았다: 보낸 사람에게는 답글이 없던 때로 돌아가고, 자기 글을 모두 다시 지울 수 있다.
    expect([await myStatus(), await unreadReplies()]).toEqual(['seen', 0]);
    expect((await openMine(sent.id)).messages.map((message) => [message.body, message.unread, message.deletable])).toEqual([
      ['첫 글', false, true],
      ['덧붙인 글', false, true],
    ]);
    expect(rowsOf(world.ctx, 'SELECT COUNT(*) AS n FROM feedback_messages')).toEqual([{ n: 2 }]);
  });

  test('deleting an earlier reply keeps the later one: the sender’s messages before it stay locked', async () => {
    const sent = await sendFeedbackOk(world, world.member.token, '첫 글');
    const replied = await reply(sent.id, '답글 하나');
    await append(sent.id, '덧붙인 글');
    const later = await reply(sent.id, '답글 둘');
    expect(later.messages.map((message) => message.deletable)).toEqual([false, true, false, true]);
    await append(sent.id, '또 덧붙인 글');

    const { thread } = dataOf(await remove(sent.id, replied.messages[1]?.id));
    expect(thread.messages.map((message) => [message.body, message.deletable])).toEqual([
      ['첫 글', false],
      ['덧붙인 글', false],
      ['답글 둘', true],
      ['또 덧붙인 글', false],
    ]);
    expect(thread.status).toBe('updated');
    expect([await myStatus(), await unreadReplies()]).toEqual(['replied', 0]);
    expect((await openMine(sent.id)).messages.map((message) => message.deletable)).toEqual([false, false, false, true]);
  });

  test('the sender’s messages and unknown ones are refused', async () => {
    const sent = await sendFeedbackOk(world, world.member.token, '첫 글');
    await reply(sent.id, '답글');
    await append(sent.id);
    const later = await reply(sent.id, '둘째 답글');

    const notMine = await remove(sent.id, sent.messages[0]?.id);
    expect([notMine.status, errorCodeOf(notMine), messageOf(notMine)]).toEqual([400, 'VALIDATION', '내가 쓴 글만 지울 수 있습니다.']);

    const other = await sendFeedbackOk(world, world.other.token, '다른 의견');
    expect(errorCodeOf(await remove(other.id, later.messages[3]?.id))).toBe('NOT_FOUND');
    expect(errorCodeOf(await remove(sent.id, 9999))).toBe('NOT_FOUND');
    expect(errorCodeOf(await remove('nope', 1))).toBe('NOT_FOUND');
    expect(errorCodeOf(await remove(sent.id, 0))).toBe('VALIDATION');
    expect(rowsOf(world.ctx, 'SELECT COUNT(*) AS n FROM feedback_messages')).toEqual([{ n: 5 }]);
  });

  test('only the operator may delete a reply', async () => {
    const sent = await sendFeedbackOk(world, world.member.token);
    const replied = await reply(sent.id);
    const replyId = replied.messages[1]?.id;
    expect((await call(world.ctx, 'DELETE', `/operator/feedback/${sent.id}/messages/${replyId}`)).status).toBe(401);
    expect(errorCodeOf(await remove(sent.id, replyId, world.member.token))).toBe('FORBIDDEN');
    expect(rowsOf(world.ctx, 'SELECT COUNT(*) AS n FROM feedback_messages')).toEqual([{ n: 2 }]);
  });

  test('an unread reply that is deleted no longer counts for the sender, whose message becomes deletable again', async () => {
    const sent = await sendFeedbackOk(world, world.member.token, '첫 글');
    const replied = await reply(sent.id);
    expect([await myStatus(), await unreadReplies()]).toEqual(['new-reply', 1]);

    dataOf(await remove(sent.id, replied.messages[1]?.id));
    expect([await myStatus(), await unreadReplies()]).toEqual(['seen', 0]);
    const mine = await openMine(sent.id);
    expect(mine.messages.map((message) => [message.body, message.unread, message.deletable])).toEqual([['첫 글', false, true]]);
  });

  test('deleting the newest of two replies leaves the sender with the earlier one, read or not as before', async () => {
    const sent = await sendFeedbackOk(world, world.member.token, '첫 글');
    await reply(sent.id, '답글 하나');
    await openMine(sent.id);
    const second = await reply(sent.id, '답글 둘');
    expect([await myStatus(), await unreadReplies()]).toEqual(['new-reply', 1]);

    const { thread } = dataOf(await remove(sent.id, second.messages[2]?.id));
    expect([thread.status, thread.messages.map((message) => message.deletable)]).toEqual(['replied', [false, true]]);
    expect([await myStatus(), await unreadReplies()]).toEqual(['replied', 0]);

    // 지운 글의 번호는 다시 쓰이지 않는다: 그 뒤의 새 답글은 새 글로 보인다.
    await reply(sent.id, '답글 셋');
    expect([await myStatus(), await unreadReplies()]).toEqual(['new-reply', 1]);
    expect((await openMine(sent.id)).messages.map((message) => [message.body, message.unread])).toEqual([
      ['첫 글', false],
      ['답글 하나', false],
      ['답글 셋', true],
    ]);
  });
});
