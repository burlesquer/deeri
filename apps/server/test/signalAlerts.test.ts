import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, test } from 'vitest';
import { call, dataOf, teamIdOf, type TestContext } from './helpers/testApp.js';
import { createOperatorWorld, noticeBody, sendFeedbackOk } from './helpers/operator.js';
import { approveOk, pushAccount, request as parkingRequest } from './helpers/parking.js';
import { addEntryOk, comment, createSpaceTeam, writePost } from './helpers/teamSpace.js';
import { createWeeklyTeam, requestCollection } from './helpers/weeklyReport.js';

/**
 * 알림 하나하나를 끝까지 본다: 누가 무엇을 하면 (1) 받을 사람의 열린 연결에 그 주제의 신호가 오고,
 * (2) 그 사람이 요약을 다시 받으면 전과 달라져 있다(느낌표가 켜질 거리가 생겼다).
 * PROBE_VIA를 주면 그 주소(프록시)를 거쳐 연결한다. 그때 서버는 18787번에서 듣는다.
 */
const VIA = process.env['PROBE_VIA'];
const opened: TestContext[] = [];
afterEach(async () => {
  for (const ctx of opened.splice(0)) await ctx.app.close();
});

async function serve(ctx: TestContext): Promise<string> {
  opened.push(ctx);
  await ctx.app.listen(VIA ? { port: 18787, host: '0.0.0.0' } : { port: 0, host: '127.0.0.1' });
  return VIA ?? `http://127.0.0.1:${(ctx.app.server.address() as AddressInfo).port}`;
}

interface Alert {
  ctx: TestContext;
  base: string;
  /** 알림을 받을 사람 */
  token: string;
  topic: string;
  /** 그 사람의 메뉴가 읽는 요약 */
  summary: string;
  act: () => Promise<unknown>;
}

async function expectAlert({ ctx, base, token, topic, summary, act }: Alert): Promise<void> {
  const read = async (): Promise<string> => JSON.stringify(dataOf(await call(ctx, 'GET', summary, { token })));
  const abort = new AbortController();
  const res = await fetch(`${base}/signals`, { headers: { authorization: `Bearer ${token}` }, signal: abort.signal });
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let text = '';
  const until = async (needle: string): Promise<void> => {
    while (!text.includes(needle)) {
      const { done, value } = await reader.read();
      if (done) throw new Error(`stream ended before "${needle}"`);
      text += decoder.decode(value, { stream: true });
    }
  };
  await until(': connected');
  const before = await read();
  await act();
  await until(`"topic":"${topic}"`);
  expect(await read(), `${summary} should change after ${topic}`).not.toBe(before);
  abort.abort();
}

describe('each alert reaches the one it is for', () => {
  test('board: a new post to teammates, a comment to the author', async () => {
    const team = await createSpaceTeam();
    const base = await serve(team.ctx);
    const common = { ctx: team.ctx, base, topic: 'team-space', summary: '/team-space/overview' };
    let postId = '';
    await expectAlert({ ...common, token: team.member.token, act: async () => void (postId = (await writePost(team, team.admin.token)).id) });
    await expectAlert({ ...common, token: team.admin.token, act: () => comment(team, team.member.token, postId) });
  });

  test('schedule: a new entry to teammates', async () => {
    const team = await createSpaceTeam();
    const base = await serve(team.ctx);
    await expectAlert({
      ctx: team.ctx, base, token: team.member.token, topic: 'team-space', summary: '/team-space/overview',
      act: () => addEntryOk(team, team.admin.token),
    });
  });

  test('parking: a request to the manager, the result to the one who asked', async () => {
    const team = await createSpaceTeam();
    const base = await serve(team.ctx);
    dataOf(await pushAccount(team, team.admin.token));
    const common = { ctx: team.ctx, base, topic: 'parking', summary: '/parking/overview' };
    let id = '';
    await expectAlert({ ...common, token: team.admin.token, act: async () => void (id = (await parkingRequest(team, team.member.token)).id) });
    await expectAlert({ ...common, token: team.member.token, act: () => approveOk(team, team.admin.token, id) });
  });

  test('team: a join request to the admin, the approval to the one who asked', async () => {
    const team = await createSpaceTeam();
    const base = await serve(team.ctx);
    const teamId = teamIdOf(team.ctx, team.code);
    await expectAlert({
      ctx: team.ctx, base, token: team.admin.token, topic: 'team', summary: '/teams/mine',
      act: async () => dataOf(await call(team.ctx, 'POST', '/teams/join', { token: team.loner.token, body: { teamId } })),
    });
    await expectAlert({
      ctx: team.ctx, base, token: team.loner.token, topic: 'team', summary: '/me',
      act: async () => dataOf(await call(team.ctx, 'POST', '/teams/mine/requests/approve', { token: team.admin.token, body: { userId: team.loner.user.id } })),
    });
  });

  test('support: a notice to everyone, a reply to the one who wrote', async () => {
    const world = await createOperatorWorld();
    const base = await serve(world.ctx);
    const common = { ctx: world.ctx, base, token: world.member.token, topic: 'support', summary: '/support/overview' };
    await expectAlert({ ...common, act: async () => dataOf(await call(world.ctx, 'POST', '/operator/notices', { token: world.operator.token, body: noticeBody() })) });
    const thread = await sendFeedbackOk(world, world.member.token);
    await expectAlert({
      ...common,
      act: async () => dataOf(await call(world.ctx, 'POST', `/operator/feedback/${thread.id}/messages`, { token: world.operator.token, body: { body: '확인했습니다.' } })),
    });
  });

  test('weekly report: a collection request to the members', async () => {
    const team = await createWeeklyTeam();
    const base = await serve(team.ctx);
    await expectAlert({
      ctx: team.ctx, base, token: team.member.token, topic: 'weekly-report', summary: '/weekly-report/overview',
      act: async () => dataOf(await requestCollection(team.ctx, team.manager.token)),
    });
  });
});
