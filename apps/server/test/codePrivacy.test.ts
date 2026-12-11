import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import type { SessionResult, TeamDto, TeamSearchResult, UserDto } from '@deeri/shared';
import { maskTeamCode } from '../src/features/teams/maskCode.js';
import {
  call,
  createTeamWithAdmin,
  createTestApp,
  dataOf,
  errorCodeOf,
  signupAndJoin,
  signupPersonal,
  type TestContext,
  DEPARTMENT,
} from './helpers/testApp.js';

describe('maskTeamCode', () => {
  test('keeps the first two characters and stars the rest', () => {
    expect(maskTeamCode('K52NZX')).toBe('K5****');
    expect(maskTeamCode('ABCDEF')).toBe('AB****');
  });

  test('is always six characters, whatever it is given', () => {
    expect(maskTeamCode('')).toBe('******');
    expect(maskTeamCode('A')).toBe('A*****');
    expect(maskTeamCode('ABCDEFGHJK')).toBe('AB****');
  });
});

describe('the team code is visible to members only', () => {
  let ctx: TestContext;
  let admin: SessionResult;
  let code: string;
  let team: TeamDto;
  let outsider: SessionResult;
  const seen: unknown[] = [];

  /** 비멤버가 받은 응답 본문을 모두 모아 둔다. */
  const asOutsider = async <T>(method: 'GET' | 'POST', url: string, body?: object) => {
    const res = await call<T>(ctx, method, url, {
      token: outsider.token,
      ...(body ? { body } : {}),
    });
    seen.push(res.body);
    return res;
  };
  const search = (q: string) =>
    asOutsider<TeamSearchResult>('GET', `/teams/search?q=${encodeURIComponent(q)}`);

  beforeEach(async () => {
    seen.length = 0;
    ctx = await createTestApp();
    ({ admin, code, team } = await createTeamWithAdmin(ctx, 'U0000AAAA', 'team_admin', '디자인팀'));
    outsider = await signupPersonal(ctx, 'U0000BBBB', 'outsider_1');
  });
  afterEach(async () => {
    expect(JSON.stringify(seen)).not.toContain(code);
    await ctx.app.close();
  });

  test('search returns only the masked code', async () => {
    const found = dataOf(await search('디자인')).items;

    expect(found).toEqual([
      { id: team.id, department: DEPARTMENT, name: '디자인팀', maskedCode: maskTeamCode(code), memberCount: 1 },
    ]);
    expect(found[0]?.maskedCode).toMatch(/^[A-Z2-9]{2}\*{4}$/);
  });

  test('searching for the full code, or part of it, does not find the team', async () => {
    expect(dataOf(await search(code)).items).toEqual([]);
    expect(dataOf(await search(code.toLowerCase())).items).toEqual([]);
    expect(dataOf(await search(code.slice(0, 4))).items).toEqual([]);
  });

  test('a team is found by a code-like query only when its name contains it', async () => {
    const named = await createTeamWithAdmin(ctx, 'U0000CCCC', 'other_admin', `${code} 팬클럽`);

    const found = dataOf(await search(code)).items;

    expect(found.map((t) => t.id)).toEqual([named.team.id]);
    seen.length = 0; // 이 테스트에서는 이름에 일부러 코드 문자열을 넣었다.
    expect(JSON.stringify(found)).not.toContain(named.code);
  });

  test('search → request → pending /me → rejected: the code never appears', async () => {
    const found = dataOf(await search('디자인')).items;
    const requested = await asOutsider<UserDto>('POST', '/teams/join', { teamId: found[0]?.id });
    const pending = await asOutsider<UserDto>('GET', '/me');
    dataOf(
      await call(ctx, 'POST', '/teams/mine/requests/reject', {
        token: admin.token,
        body: { userId: outsider.user.id },
      }),
    );
    const after = await asOutsider<UserDto>('GET', '/me');

    expect(dataOf(requested).pendingJoin).toEqual({
      teamId: team.id,
      teamDepartment: DEPARTMENT,
      teamName: '디자인팀',
      requestedAt: expect.any(String),
    });
    expect(dataOf(pending).pendingJoin).toEqual(dataOf(requested).pendingJoin);
    expect(dataOf(after)).toMatchObject({ team: null, pendingJoin: null });
    expect(seen).toHaveLength(4);
    expect(ctx.sender.notifications).toHaveLength(2);
    expect(JSON.stringify(ctx.sender.notifications)).not.toContain(code);
  });

  test('cancel and error responses do not echo the code either', async () => {
    dataOf(await asOutsider('POST', '/teams/join', { teamId: team.id }));
    dataOf(await asOutsider('POST', '/teams/join/cancel'));

    const codeAsId = await asOutsider('POST', '/teams/join', { teamId: code });
    const both = await asOutsider('POST', '/teams/join', { teamId: team.id, teamCode: code });

    expect(errorCodeOf(codeAsId)).toBe('TEAM_NOT_FOUND');
    expect(errorCodeOf(both)).toBe('VALIDATION');
  });

  test('joining with a code heard from a member does not echo it back', async () => {
    const requested = await asOutsider<UserDto>('POST', '/teams/join', { teamCode: code });
    const pending = await asOutsider<UserDto>('GET', '/me');

    expect(dataOf(requested).pendingJoin).toMatchObject({ teamId: team.id });
    expect(dataOf(pending).pendingJoin).toMatchObject({ teamId: team.id });
    expect(JSON.stringify(ctx.sender.notifications)).not.toContain(code);
  });

  test('a user with no team can never obtain a TeamDto', async () => {
    dataOf(await asOutsider('POST', '/teams/join', { teamId: team.id }));
    const target = { userId: admin.user.id };

    const responses = [
      await asOutsider('GET', '/teams/mine'),
      await asOutsider('POST', '/teams/mine/requests/approve', { userId: outsider.user.id }),
      await asOutsider('POST', '/teams/mine/requests/reject', { userId: outsider.user.id }),
      await asOutsider('POST', '/teams/mine/transfer', target),
      await asOutsider('POST', '/teams/mine/leave', { successorId: admin.user.id }),
    ];

    for (const res of responses) expect(errorCodeOf(res)).toBe('NOT_IN_TEAM');
  });

  test('a member of another team only ever gets their own team', async () => {
    const other = await createTeamWithAdmin(ctx, 'U0000CCCC', 'other_admin', '개발팀');
    const asker = await signupPersonal(ctx, 'U0000DDDD', 'late_joiner');
    dataOf(await call(ctx, 'POST', '/teams/join', { token: asker.token, body: { teamId: team.id } }));
    const member = await signupAndJoin(ctx, 'U0000EEEE', 'team_member', code, admin.token);
    outsider = other.admin;

    const mine = await asOutsider<TeamDto>('GET', '/teams/mine');
    const approve = await asOutsider('POST', '/teams/mine/requests/approve', { userId: asker.user.id });
    const reject = await asOutsider('POST', '/teams/mine/requests/reject', { userId: asker.user.id });
    const transfer = await asOutsider('POST', '/teams/mine/transfer', { userId: member.user.id });
    const leave = await asOutsider('POST', '/teams/mine/leave', { successorId: member.user.id });

    expect(dataOf(mine).id).toBe(other.team.id);
    expect(errorCodeOf(approve)).toBe('JOIN_REQUEST_NOT_FOUND');
    expect(errorCodeOf(reject)).toBe('JOIN_REQUEST_NOT_FOUND');
    expect(errorCodeOf(transfer)).toBe('NOT_FOUND');
    expect(leave.status).toBe(200); // 혼자인 관리자라 자기 팀만 없어진다.
  });

  test('members do see the full code', async () => {
    const member = await signupAndJoin(ctx, 'U0000CCCC', 'team_member', code, admin.token);

    const mine = dataOf(await call<TeamDto>(ctx, 'GET', '/teams/mine', { token: member.token }));
    const me = dataOf(await call<UserDto>(ctx, 'GET', '/me', { token: member.token }));

    expect(mine.code).toBe(code);
    expect(me.team?.code).toBe(code);
  });
});
