import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { SIGNAL_LIMITS } from '@deeri/shared';
import { createSignalHub } from '../src/features/signals/hub.js';
import { signalRuleOf } from '../src/features/signals/topics.js';
import { call } from './helpers/testApp.js';
import { createSpaceTeam, writePost, type SpaceTeam } from './helpers/teamSpace.js';

describe('signalRuleOf', () => {
  test('writes inside a team go to the team, by feature', () => {
    expect(signalRuleOf('POST', '/board/posts')).toEqual({ topic: 'team-space', audience: 'team' });
    expect(signalRuleOf('DELETE', '/board/posts/a/comments/b')).toEqual({ topic: 'team-space', audience: 'team' });
    expect(signalRuleOf('PUT', '/schedule/abc?x=1')).toEqual({ topic: 'team-space', audience: 'team' });
    expect(signalRuleOf('POST', '/schedule')).toEqual({ topic: 'team-space', audience: 'team' });
    expect(signalRuleOf('POST', '/parking/requests/approve')).toEqual({ topic: 'parking', audience: 'team' });
    expect(signalRuleOf('POST', '/assets/admin/collection')).toEqual({ topic: 'assets', audience: 'team' });
    expect(signalRuleOf('PUT', '/weekly-report/admin/auto-collection')).toEqual({ topic: 'weekly-report', audience: 'team' });
    expect(signalRuleOf('PUT', '/welfare/admin/credit')).toEqual({ topic: 'welfare', audience: 'team' });
  });

  test('joining a team, notices and feedback go to everyone', () => {
    expect(signalRuleOf('POST', '/teams/join')).toEqual({ topic: 'team', audience: 'all' });
    expect(signalRuleOf('POST', '/operator/notices')).toEqual({ topic: 'support', audience: 'all' });
    expect(signalRuleOf('POST', '/operator/feedback/1/messages')).toEqual({ topic: 'support', audience: 'all' });
    expect(signalRuleOf('POST', '/feedback')).toEqual({ topic: 'support', audience: 'all' });
  });

  test('reads and unrelated writes make no signal', () => {
    expect(signalRuleOf('GET', '/board/posts')).toBeNull();
    expect(signalRuleOf('POST', '/auth/login')).toBeNull();
    expect(signalRuleOf('PUT', '/me/profile')).toBeNull();
    expect(signalRuleOf('POST', '/asana/meetings/sync')).toBeNull();
  });

  test('writes that only change what the caller sees make no signal', () => {
    for (const url of ['/schedule/seen', '/notices/seen', '/notices/abc/seen', '/welfare/transactions/ack', '/parking/account', '/parking/account/expire', '/welfare/account/verified', '/welfare/collect/failure']) {
      expect([url, signalRuleOf('POST', url)]).toEqual([url, null]);
    }
  });
});

describe('signal hub', () => {
  const subscription = (log: string[], name: string) => ({
    listener: (topic: string) => void log.push(`${name}:${topic}`),
    close: () => void log.push(`${name}:closed`),
  });

  test('sends to the named users only, once each, and to everyone', () => {
    const hub = createSignalHub();
    const log: string[] = [];
    hub.subscribe('a', subscription(log, 'a'));
    hub.subscribe('b', subscription(log, 'b'));

    hub.toUsers(['a', 'a', 'nobody'], 'parking');
    hub.toAll('support');

    expect(log).toEqual(['a:parking', 'a:support', 'b:support']);
  });

  test('stops sending after unsubscribe', () => {
    const hub = createSignalHub();
    const log: string[] = [];
    const off = hub.subscribe('a', subscription(log, 'a'));
    off();
    hub.toAll('team');
    expect(log).toEqual([]);
    expect(hub.size()).toBe(0);
  });

  test('closes the oldest connection of a user over the limit', () => {
    const hub = createSignalHub();
    const log: string[] = [];
    for (let index = 0; index <= SIGNAL_LIMITS.connectionsPerUser; index += 1) {
      hub.subscribe('a', subscription(log, `c${index}`));
    }
    expect(log).toEqual(['c0:closed']);
    expect(hub.size()).toBe(SIGNAL_LIMITS.connectionsPerUser);
  });
});

describe('GET /signals', () => {
  let team: SpaceTeam;
  let base: string;

  beforeEach(async () => {
    team = await createSpaceTeam();
    await team.ctx.app.listen({ port: 0, host: '127.0.0.1' });
    base = `http://127.0.0.1:${(team.ctx.app.server.address() as AddressInfo).port}`;
  });
  afterEach(async () => {
    await team.ctx.app.close();
  });

  /** 연결을 열고, 받은 글을 모아 두는 읽개를 돌려준다. */
  async function open(token: string) {
    const abort = new AbortController();
    const res = await fetch(`${base}/signals`, { headers: { authorization: `Bearer ${token}` }, signal: abort.signal });
    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let text = '';
    const until = async (needle: string): Promise<string> => {
      while (!text.includes(needle)) {
        const { done, value } = await reader.read();
        if (done) throw new Error(`stream ended before "${needle}": ${text}`);
        text += decoder.decode(value, { stream: true });
      }
      return text;
    };
    await until(': connected');
    return { res, until, text: () => text, close: () => abort.abort() };
  }

  test('needs a login', async () => {
    expect((await call(team.ctx, 'GET', '/signals')).status).toBe(401);
  });

  test('a new post reaches a teammate, and not someone outside the team', async () => {
    const member = await open(team.member.token);
    const loner = await open(team.loner.token);
    expect(member.res.headers.get('content-type')).toContain('text/event-stream');

    await writePost(team, team.admin.token);
    await member.until('data: {"topic":"team-space"}');
    // 팀 밖의 사람에게는 가지 않았다: 뒤이어 모두에게 가는 신호를 내어, 그 앞에 아무것도 없었는지 본다.
    await call(team.ctx, 'POST', '/feedback', { token: team.admin.token, body: { body: '의견', os: 'windows' } });
    const got = await loner.until('"topic":"support"');
    expect(got).not.toContain('team-space');

    member.close();
    loner.close();
  });

  test('a failed write makes no signal', async () => {
    const member = await open(team.member.token);
    await call(team.ctx, 'POST', '/board/posts', { token: team.admin.token, body: {} });
    await writePost(team, team.admin.token);
    const got = await member.until('team-space');
    expect(got.match(/team-space/g)).toHaveLength(1);
    member.close();
  });

  test('closing the server ends open connections', async () => {
    const member = await open(team.member.token);
    await team.ctx.app.close();
    await expect(member.until('never')).rejects.toThrow();
  });
});

describe('asana: telling attendees at once', () => {
  let team: SpaceTeam;
  let base: string;
  beforeEach(async () => {
    team = await createSpaceTeam();
    await team.ctx.app.listen({ port: 0, host: '127.0.0.1' });
    base = `http://127.0.0.1:${(team.ctx.app.server.address() as AddressInfo).port}`;
  });
  afterEach(async () => {
    await team.ctx.app.close();
  });

  const account = (token: string, gid: unknown) => call(team.ctx, 'PUT', '/asana/account', { token, body: { gid } });
  const notify = (token: string, gids: unknown) => call(team.ctx, 'POST', '/asana/meetings/notify', { token, body: { gids } });

  async function listen(token: string) {
    const abort = new AbortController();
    const res = await fetch(`${base}/signals`, { headers: { authorization: `Bearer ${token}` }, signal: abort.signal });
    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let text = '';
    const until = async (needle: string): Promise<string> => {
      while (!text.includes(needle)) {
        const { done, value } = await reader.read();
        if (done) throw new Error(`stream ended before "${needle}": ${text}`);
        text += decoder.decode(value, { stream: true });
      }
      return text;
    };
    await until(': connected');
    return { until, close: () => abort.abort() };
  }

  test('the routes need a login and a well-formed id', async () => {
    expect((await call(team.ctx, 'PUT', '/asana/account', { body: { gid: '1' } })).status).toBe(401);
    expect((await call(team.ctx, 'DELETE', '/asana/account')).status).toBe(401);
    expect((await call(team.ctx, 'POST', '/asana/meetings/notify', { body: { gids: [] } })).status).toBe(401);
    expect((await account(team.member.token, 'bad id!')).status).toBe(400);
    expect((await notify(team.member.token, Array.from({ length: 31 }, (_, index) => String(index)))).status).toBe(400);
  });

  test('saving the id twice keeps one row, and unlinking removes it', async () => {
    await account(team.member.token, '111');
    await account(team.member.token, '222');
    const rows = () => team.ctx.db.prepare('SELECT asana_gid FROM asana_accounts').all().map((row) => String(row['asana_gid']));
    expect(rows()).toEqual(['222']);
    expect((await call(team.ctx, 'DELETE', '/asana/account', { token: team.member.token })).status).toBe(200);
    expect(rows()).toEqual([]);
  });

  test('attendees who use Deeri get the signal, even outside my team; the caller and strangers do not', async () => {
    await account(team.admin.token, '100');
    await account(team.member.token, '200');
    await account(team.outsider.token, '300');
    await account(team.third.token, '400');
    const admin = await listen(team.admin.token);
    const member = await listen(team.member.token);
    const outsider = await listen(team.outsider.token);
    const third = await listen(team.third.token);

    // 관리자가 회의를 잡았다: 참석자는 자신(100), 팀원(200), 다른 팀 사람(300), Deeri를 쓰지 않는 사람(999)
    expect((await notify(team.admin.token, ['100', '200', '300', '999'])).status).toBe(200);
    await member.until('"topic":"asana"');
    await outsider.until('"topic":"asana"');

    // 부른 사람과 참석자가 아닌 사람에게는 가지 않았다: 모두에게 가는 신호를 뒤이어 내어 그 앞이 비었는지 본다.
    await call(team.ctx, 'POST', '/feedback', { token: team.member.token, body: { body: '의견', os: 'windows' } });
    expect(await admin.until('"topic":"support"')).not.toContain('asana');
    expect(await third.until('"topic":"support"')).not.toContain('asana');

    for (const one of [admin, member, outsider, third]) one.close();
  });
});
