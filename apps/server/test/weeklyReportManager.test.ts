import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import type { SessionResult, TeamDto, UserDto } from '@deeri/shared';
import {
  call,
  createTeamWithAdmin,
  createTestApp,
  dataOf,
  errorCodeOf,
  PASSWORD,
  signupAndJoin,
  signupPersonal,
  teamInvariantViolations,
  type TestContext,
} from './helpers/testApp.js';

let ctx: TestContext;
let admin: SessionResult;
let member: SessionResult;
let other: SessionResult;
let code: string;

beforeEach(async () => {
  ctx = await createTestApp();
  ({ admin, code } = await createTeamWithAdmin(ctx, 'U0000AAAA', 'team_admin', '디자인팀'));
  member = await signupAndJoin(ctx, 'U0000BBBB', 'member_one', code, admin.token);
  other = await signupAndJoin(ctx, 'U0000CCCC', 'member_two', code, admin.token);
});
afterEach(async () => {
  expect(teamInvariantViolations(ctx.db)).toEqual([]);
  await ctx.app.close();
});

const assign = (token: string | undefined, userId: unknown) =>
  call<TeamDto>(ctx, 'POST', '/teams/mine/weekly-report-manager', {
    ...(token ? { token } : {}),
    body: { userId },
  });
const me = async (token: string) => dataOf(await call<UserDto>(ctx, 'GET', '/me', { token }));
const mine = async (token: string) => dataOf(await call<TeamDto>(ctx, 'GET', '/teams/mine', { token }));
const managersOf = (team: TeamDto) => team.members.filter((m) => m.weeklyReportManager).map((m) => m.nickname);
const adminsOf = (team: TeamDto) => team.members.filter((m) => m.role === 'admin').map((m) => m.nickname);

describe('weekly report manager role', () => {
  test('the team creator starts as both admin and weekly report manager', async () => {
    expect(managersOf(await mine(admin.token))).toEqual(['team_admin']);
    expect((await me(admin.token)).team).toMatchObject({ role: 'admin', weeklyReportManager: true });
    expect((await me(member.token)).team).toMatchObject({ role: 'member', weeklyReportManager: false });
  });

  test('the admin assigns a member, and exactly one manager remains', async () => {
    const res = await assign(admin.token, member.user.id);

    expect(res.status).toBe(200);
    expect(managersOf(dataOf(res))).toEqual(['member_one']);
    expect((await me(member.token)).team).toMatchObject({ role: 'member', weeklyReportManager: true });
    expect((await me(admin.token)).team).toMatchObject({ role: 'admin', weeklyReportManager: false });
  });

  test('the admin may take the role back for themself', async () => {
    dataOf(await assign(admin.token, member.user.id));

    const res = await assign(admin.token, admin.user.id);

    expect(managersOf(dataOf(res))).toEqual(['team_admin']);
  });

  test('only the team admin may assign: members and even the current weekly report manager get FORBIDDEN', async () => {
    dataOf(await assign(admin.token, member.user.id));

    expect(errorCodeOf(await assign(member.token, other.user.id))).toBe('FORBIDDEN');
    expect(errorCodeOf(await assign(other.token, other.user.id))).toBe('FORBIDDEN');
    expect(managersOf(await mine(admin.token))).toEqual(['member_one']);
  });

  test('the target must be a member of the same team', async () => {
    const outsider = await signupPersonal(ctx, 'U0000DDDD', 'outsider_1');
    const elsewhere = await createTeamWithAdmin(ctx, 'U0000EEEE', 'other_admin', '다른팀');

    expect(errorCodeOf(await assign(admin.token, outsider.user.id))).toBe('NOT_FOUND');
    expect(errorCodeOf(await assign(admin.token, elsewhere.admin.user.id))).toBe('NOT_FOUND');
    expect(errorCodeOf(await assign(admin.token, 'no-such-user'))).toBe('NOT_FOUND');
    expect(managersOf(await mine(admin.token))).toEqual(['team_admin']);
  });

  test('needs a session, a team and a valid body', async () => {
    const outsider = await signupPersonal(ctx, 'U0000DDDD', 'outsider_1');

    expect((await assign(undefined, member.user.id)).status).toBe(401);
    expect(errorCodeOf(await assign(outsider.token, member.user.id))).toBe('NOT_IN_TEAM');
    expect(errorCodeOf(await assign(admin.token, ''))).toBe('VALIDATION');
    expect(errorCodeOf(await assign(admin.token, 42))).toBe('VALIDATION');
  });

  test('the weekly report manager and the welfare manager are assigned independently', async () => {
    dataOf(await assign(admin.token, member.user.id));
    dataOf(
      await call(ctx, 'POST', '/teams/mine/welfare-manager', { token: admin.token, body: { userId: other.user.id } }),
    );

    const team = await mine(admin.token);
    expect(managersOf(team)).toEqual(['member_one']);
    expect(team.members.filter((m) => m.welfareManager).map((m) => m.nickname)).toEqual(['member_two']);
    expect((await me(member.token)).team).toMatchObject({ weeklyReportManager: true, welfareManager: false });
  });

  test('transferring the admin role does not move the weekly report manager', async () => {
    dataOf(await call(ctx, 'POST', '/teams/mine/transfer', { token: admin.token, body: { userId: member.user.id } }));

    const team = await mine(admin.token);
    expect(adminsOf(team)).toEqual(['member_one']);
    expect(managersOf(team)).toEqual(['team_admin']);
  });

  test('when the weekly report manager (a member) leaves, the role returns to the admin', async () => {
    dataOf(await assign(admin.token, member.user.id));

    dataOf(await call(ctx, 'POST', '/teams/mine/leave', { token: member.token }));

    expect(managersOf(await mine(admin.token))).toEqual(['team_admin']);
  });

  test('a member who holds every manager role leaves: all of them return to the admin', async () => {
    for (const role of ['welfare', 'asset', 'parking', 'weekly-report']) {
      dataOf(
        await call(ctx, 'POST', `/teams/mine/${role}-manager`, { token: admin.token, body: { userId: member.user.id } }),
      );
    }
    const held = { welfareManager: true, assetManager: true, parkingManager: true, weeklyReportManager: true };
    expect((await me(member.token)).team).toMatchObject({ role: 'member', ...held });

    dataOf(await call(ctx, 'POST', '/teams/mine/leave', { token: member.token }));

    expect((await me(admin.token)).team).toMatchObject({ role: 'admin', ...held });
  });

  test('when an admin who is also weekly report manager leaves, the successor gets both roles', async () => {
    dataOf(
      await call(ctx, 'POST', '/teams/mine/leave', { token: admin.token, body: { successorId: other.user.id } }),
    );

    const team = await mine(other.token);
    expect(adminsOf(team)).toEqual(['member_two']);
    expect(managersOf(team)).toEqual(['member_two']);
  });

  test('when the admin leaves but someone else is weekly report manager, that person keeps the role', async () => {
    dataOf(await assign(admin.token, member.user.id));

    dataOf(
      await call(ctx, 'POST', '/teams/mine/leave', { token: admin.token, body: { successorId: other.user.id } }),
    );

    const team = await mine(other.token);
    expect(adminsOf(team)).toEqual(['member_two']);
    expect(managersOf(team)).toEqual(['member_one']);
  });

  test('deleting the weekly report manager\'s account hands the role to the admin', async () => {
    dataOf(await assign(admin.token, member.user.id));

    const res = await call(ctx, 'POST', '/me/delete', { token: member.token, body: { currentPassword: PASSWORD } });

    expect(res.status).toBe(200);
    expect(managersOf(await mine(admin.token))).toEqual(['team_admin']);
  });

  test('deleting an admin+manager account with a successor moves both roles; a lone admin deletes the team', async () => {
    dataOf(
      await call(ctx, 'POST', '/me/delete', {
        token: admin.token,
        body: { currentPassword: PASSWORD, successorId: member.user.id },
      }),
    );
    const team = await mine(member.token);
    expect(adminsOf(team)).toEqual(['member_one']);
    expect(managersOf(team)).toEqual(['member_one']);

    const lone = await createTeamWithAdmin(ctx, 'U0000FFFF', 'lone_admin', '혼자팀');
    dataOf(await call(ctx, 'POST', '/teams/mine/leave', { token: lone.admin.token }));
    expect(ctx.db.prepare('SELECT id FROM teams WHERE id = ?').get(lone.team.id)).toBeUndefined();
  });
});
