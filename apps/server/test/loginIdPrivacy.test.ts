import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import type { SessionResult, TeamDto } from '@deeri/shared';
import {
  call,
  createTestApp,
  dataOf,
  signupPersonal,
  type TestContext,
} from './helpers/testApp.js';

/** 로그인 아이디와 닉네임을 서로 전혀 다르게 해서, 응답에 어느 쪽이 실렸는지 가려낸다. */
const PEOPLE = {
  admin: { slackId: 'U0000AAAA', loginId: 'login_of_admin', nickname: '관리자님' },
  member: { slackId: 'U0000BBBB', loginId: 'login_of_member', nickname: '팀원님' },
  second: { slackId: 'U0000CCCC', loginId: 'login_of_second', nickname: '둘째님' },
  asker: { slackId: 'U0000DDDD', loginId: 'login_of_asker', nickname: '신청자님' },
  rejected: { slackId: 'U0000EEEE', loginId: 'login_of_reject', nickname: '거절된분' },
} as const;
type Name = keyof typeof PEOPLE;
const NAMES = Object.keys(PEOPLE) as Name[];

let ctx: TestContext;
const sessions = {} as Record<Name, SessionResult>;
const seen = {} as Record<Name, unknown[]>;

beforeEach(async () => {
  ctx = await createTestApp();
  for (const name of NAMES) {
    const person = PEOPLE[name];
    sessions[name] = await signupPersonal(ctx, person.slackId, person.loginId, person.nickname);
    seen[name] = [];
  }
});
afterEach(async () => {
  await ctx.app.close();
});

/** 요청을 보내고, 그 사람이 받은 응답 본문을 모아 둔다. */
async function as<T = unknown>(
  name: Name,
  method: 'GET' | 'POST' | 'PUT',
  url: string,
  body?: object,
): Promise<T> {
  const res = await call<T>(ctx, method, url, {
    token: sessions[name].token,
    ...(body ? { body } : {}),
  });
  seen[name].push(res.body);
  return dataOf(res);
}

describe('nobody receives another person’s login ID', () => {
  test('a member and an admin walk through every team response', async () => {
    const idOf = (name: Name) => sessions[name].user.id;
    const team = await as<TeamDto>('admin', 'POST', '/teams/create', { department: '테스트본부', name: '디자인팀' });
    await as('admin', 'GET', '/me');

    // 가입 요청 → 승인/거절
    for (const name of ['member', 'second', 'asker', 'rejected'] as const) {
      await as(name, 'GET', '/teams/search?q=%EB%94%94%EC%9E%90%EC%9D%B8');
      await as(name, 'POST', '/teams/join', { teamId: team.id });
      await as(name, 'GET', '/me');
    }
    const withRequests = await as<TeamDto>('admin', 'GET', '/teams/mine');
    await as('admin', 'POST', '/teams/mine/requests/approve', { userId: idOf('member') });
    await as('admin', 'POST', '/teams/mine/requests/approve', { userId: idOf('second') });
    await as('admin', 'POST', '/teams/mine/requests/reject', { userId: idOf('rejected') });
    // 팀원이 보는 화면
    const asMember = await as<TeamDto>('member', 'GET', '/teams/mine');
    await as('member', 'GET', '/me');
    await as('member', 'PUT', '/me/profile', { nickname: PEOPLE.member.nickname, name: '홍길동' });
    await as('asker', 'POST', '/teams/join/cancel');
    await as('asker', 'POST', '/teams/join', { teamCode: team.code });
    // 관리자 양도 → 새 관리자가 보는 화면 → 나가기
    await as('admin', 'POST', '/teams/mine/transfer', { userId: idOf('member') });
    const asNewAdmin = await as<TeamDto>('member', 'GET', '/teams/mine');
    await as('admin', 'GET', '/teams/mine');
    await as('second', 'POST', '/teams/mine/leave');
    await as('member', 'POST', '/teams/mine/leave', { successorId: idOf('admin') });
    await as('admin', 'GET', '/teams/mine');

    expect(withRequests.joinRequests.map((r) => r.nickname)).toEqual([
      '팀원님',
      '둘째님',
      '신청자님',
      '거절된분',
    ]);
    expect(asMember.members.map((m) => m.nickname)).toEqual(['관리자님', '팀원님', '둘째님']);
    expect(asNewAdmin.joinRequests.map((r) => r.nickname)).toEqual(['신청자님']);
    for (const dto of [withRequests, asMember, asNewAdmin]) {
      for (const person of [...dto.members, ...dto.joinRequests]) {
        expect(person).not.toHaveProperty('loginId');
        expect(person.slackId).toMatch(/^U0000/);
      }
    }
    for (const viewer of NAMES) {
      const bodies = JSON.stringify(seen[viewer]);
      for (const other of NAMES) {
        if (other !== viewer) expect(bodies).not.toContain(PEOPLE[other].loginId);
      }
      expect(bodies).toContain(PEOPLE[viewer].loginId); // 자기 것은 UserDto로 받는다.
    }
  });

  test('notifications name people by nickname, never by login ID', async () => {
    const team = await as<TeamDto>('admin', 'POST', '/teams/create', { department: '테스트본부', name: '디자인팀' });
    await as('asker', 'POST', '/teams/join', { teamId: team.id });
    await as('rejected', 'POST', '/teams/join', { teamId: team.id });
    await as('admin', 'POST', '/teams/mine/requests/approve', { userId: sessions.asker.user.id });
    await as('admin', 'POST', '/teams/mine/requests/reject', { userId: sessions.rejected.user.id });

    const texts = ctx.sender.notifications.map((n) => n.text);

    expect(texts).toHaveLength(4);
    expect(texts[0]).toBe(
      '신청자님님이 디자인팀 팀 가입을 요청했습니다. Deeri의 팀 › 팀원에서 승인해 주세요.',
    );
    expect(texts.join('\n')).not.toMatch(/login_of_/);
  });
});
