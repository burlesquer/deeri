import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import {
  compareVersions,
  formatClientHeader,
  parseClientHeader,
  type OperatorStatusDto,
  type OperatorTeamMemberPageDto,
  type OperatorTeamPageDto,
  type TeamDto,
} from '@deeri/shared';
import { call, createTeamWithAdmin, dataOf, signupAndJoin } from './helpers/testApp.js';
import { createOperatorWorld, rowsOf, type OperatorWorld } from './helpers/operator.js';

let world: OperatorWorld;
beforeEach(async () => {
  world = await createOperatorWorld();
});
afterEach(async () => {
  await world.ctx.app.close();
});

const HOUR = 60 * 60 * 1000;
const ping = (token: string, header: string) =>
  call(world.ctx, 'GET', '/me', { token, headers: { 'x-deeri-client': header } });
const status = async () =>
  dataOf(await call<OperatorStatusDto>(world.ctx, 'GET', '/operator/status', { token: world.operator.token }));
const versionRows = () => rowsOf(world.ctx, 'SELECT user_id, version, os, reported_at FROM client_versions ORDER BY rowid');
const DAY = 24 * HOUR;

describe('client header', () => {
  test('is parsed strictly', () => {
    expect(parseClientHeader('0.1.13; windows')).toEqual({ version: '0.1.13', os: 'windows' });
    expect(parseClientHeader('1.0.0-beta.1; macos')).toEqual({ version: '1.0.0-beta.1', os: 'macos' });
    for (const bad of ['0.1.13;windows', '0.1; windows', '0.1.13; linux', ' 0.1.13; windows', '0.1.13; windows ', 'v0.1.13; other', '', undefined, ['0.1.13; windows']]) {
      expect([bad, parseClientHeader(bad)]).toEqual([bad, null]);
    }
    expect(formatClientHeader('0.1.13', 'other')).toBe('0.1.13; other');
    expect(formatClientHeader('dev', 'windows')).toBeNull();
  });

  test('versions compare as numbers, and a release beats its pre-release', () => {
    expect(compareVersions('0.1.10', '0.1.9')).toBeGreaterThan(0);
    expect(compareVersions('1.0.0', '0.99.99')).toBeGreaterThan(0);
    expect(compareVersions('0.2.0', '0.2.0')).toBe(0);
    expect(compareVersions('0.2.0', '0.2.0-beta.1')).toBeGreaterThan(0);
    expect(compareVersions('0.2.0-beta.1', '0.2.0-beta.2')).toBeLessThan(0);
  });
});

describe('client version reporting', () => {
  test('is written once an hour per user, at once when the version changes, never for bad or anonymous requests', async () => {
    await ping(world.member.token, '0.1.12; windows');
    const first = world.ctx.clock.now();
    world.ctx.clock.advance(HOUR - 1);
    await ping(world.member.token, '0.1.12; windows');
    expect(versionRows()).toEqual([{ user_id: world.member.user.id, version: '0.1.12', os: 'windows', reported_at: first }]);

    world.ctx.clock.advance(1);
    await ping(world.member.token, '0.1.12; windows');
    expect(versionRows()[0]?.['reported_at']).toBe(first + HOUR);

    world.ctx.clock.advance(1000);
    await ping(world.member.token, '0.1.13; windows');
    expect(versionRows()).toEqual([
      { user_id: world.member.user.id, version: '0.1.13', os: 'windows', reported_at: first + HOUR + 1000 },
    ]);

    await ping(world.other.token, '9.9; windows');
    await ping('not-a-session', '0.1.13; windows');
    await call(world.ctx, 'GET', '/health', { headers: { 'x-deeri-client': '0.1.13; windows' } });
    expect(versionRows()).toHaveLength(1);
  });
});

describe('operator status', () => {
  test('counts teams, users and the users on the highest reported version, and lists each team with its members', async () => {
    const { admin, code } = await createTeamWithAdmin(world.ctx, 'U0000AAAA', 'admin_1', '디리팀', '플랫폼실');
    const joiner = await signupAndJoin(world.ctx, 'U0000BBBB', 'joiner_1', code, admin.token);
    await createTeamWithAdmin(world.ctx, 'U0000CCCC', 'admin_2', '모모팀', '개발본부');
    await ping(world.operator.token, '0.1.13; windows');
    await ping(world.member.token, '0.1.9; macos');
    await ping(world.other.token, '0.1.13; windows');
    await ping(admin.token, '0.1.10; other');

    expect(await status()).toEqual({
      teamCount: 2,
      userCount: 6,
      latestVersion: '0.1.13',
      latestVersionUsers: 2,
    });

    const teams = dataOf(
      await call<OperatorTeamPageDto>(world.ctx, 'GET', '/operator/teams?page=5', { token: world.operator.token }),
    );
    expect(teams.items.map(({ id: _id, ...rest }) => rest)).toEqual([
      { department: '플랫폼실', name: '디리팀', adminNickname: 'admin_1', memberCount: 2 },
      { department: '개발본부', name: '모모팀', adminNickname: 'admin_2', memberCount: 1 },
    ]);
    expect([teams.total, teams.page, teams.pageCount]).toEqual([2, 1, 1]);

    const teamId = teams.items[0]?.id ?? '';
    // 팀 화면이 보는 팀원과 같은 값이어야 한다(계정 번호만 빠진다).
    const mine = dataOf(await call<TeamDto>(world.ctx, 'GET', '/teams/mine', { token: admin.token }));
    const members = dataOf(
      await call<OperatorTeamMemberPageDto>(world.ctx, 'GET', `/operator/teams/${teamId}/members`, { token: world.operator.token }),
    );
    const apps = [
      { clients: [{ os: 'other', version: '0.1.10', outdated: true }], outdated: true },
      { clients: [], outdated: false },
    ];
    expect(members).toEqual({
      team: { department: '플랫폼실', name: '디리팀' },
      items: mine.members.map(({ id: _id, ...member }, index) => ({ ...member, ...apps[index] })),
      total: 2,
      page: 1,
      pageSize: 6,
      pageCount: 1,
    });
    expect(members.items.map((member) => [member.nickname, member.name, member.slackId, member.role])).toEqual([
      ['admin_1', 'Name admin', 'U0000AAAA', 'admin'],
      ['joiner_1', 'Name joiner', 'U0000BBBB', 'member'],
    ]);
    expect(Object.keys(members.items[0] ?? {}).sort()).toEqual(
      ['assetManager', 'character', 'clients', 'joinedAt', 'name', 'nickname', 'outdated', 'parkingManager', 'role', 'slackId', 'weeklyReportManager', 'welfareManager'],
    );
    const serialized = JSON.stringify(members);
    for (const secret of [admin.user.id, joiner.user.id, 'loginId', 'reported']) {
      expect([secret, serialized.includes(secret)]).toEqual([secret, false]);
    }
    const missing = await call(world.ctx, 'GET', '/operator/teams/nope/members', { token: world.operator.token });
    expect(missing.status).toBe(404);
  });

  test('one person on two OSes keeps both; a new version on one does not touch the other', async () => {
    const { admin } = await createTeamWithAdmin(world.ctx, 'U0000AAAA', 'admin_1', '디리팀');
    const membersOf = async () => {
      const teams = dataOf(await call<OperatorTeamPageDto>(world.ctx, 'GET', '/operator/teams', { token: world.operator.token }));
      const url = `/operator/teams/${teams.items[0]?.id}/members`;
      return dataOf(await call<OperatorTeamMemberPageDto>(world.ctx, 'GET', url, { token: world.operator.token })).items;
    };
    await ping(admin.token, '0.1.12; macos');
    const macAt = world.ctx.clock.now();
    world.ctx.clock.advance(1000);
    await ping(admin.token, '0.1.12; windows');
    expect((await membersOf())[0]).toMatchObject({
      clients: [
        { os: 'windows', version: '0.1.12', outdated: false },
        { os: 'macos', version: '0.1.12', outdated: false },
      ],
      outdated: false,
    });
    expect(await status()).toMatchObject({ latestVersion: '0.1.12', latestVersionUsers: 1 });

    world.ctx.clock.advance(1000);
    await ping(admin.token, '0.1.13; windows');
    expect(versionRows()).toEqual([
      { user_id: admin.user.id, version: '0.1.12', os: 'macos', reported_at: macAt },
      { user_id: admin.user.id, version: '0.1.13', os: 'windows', reported_at: macAt + 2000 },
    ]);
    // 한 기기는 최신, 한 기기는 옛 버전: 옛 버전인 사람이고 최신 버전 사용에 세지 않는다.
    expect((await membersOf())[0]).toMatchObject({
      clients: [
        { os: 'windows', version: '0.1.13', outdated: false },
        { os: 'macos', version: '0.1.12', outdated: true },
      ],
      outdated: true,
    });
    expect(await status()).toMatchObject({ latestVersion: '0.1.13', latestVersionUsers: 0 });
    expect(JSON.stringify(await membersOf())).not.toMatch(/reported|"at"/);
  });

  test('a device that has not reported for 30 days is left out of the list, the latest version and the count', async () => {
    const { admin } = await createTeamWithAdmin(world.ctx, 'U0000AAAA', 'admin_1', '디리팀');
    const clientsOf = async () => {
      const teams = dataOf(await call<OperatorTeamPageDto>(world.ctx, 'GET', '/operator/teams', { token: world.operator.token }));
      const url = `/operator/teams/${teams.items[0]?.id}/members`;
      return dataOf(await call<OperatorTeamMemberPageDto>(world.ctx, 'GET', url, { token: world.operator.token })).items[0];
    };
    // 로그인도 30일이면 풀린다: 이 테스트에서는 시계를 그보다 멀리 돌리므로 로그인을 늘려 둔다.
    world.ctx.db.prepare('UPDATE sessions SET expires_at = expires_at + ?').run(365 * DAY);
    await ping(admin.token, '0.1.9; macos');
    await ping(world.member.token, '0.2.0; windows');
    world.ctx.clock.advance(10 * DAY);
    await ping(admin.token, '0.1.13; windows');
    expect(await clientsOf()).toMatchObject({ outdated: true, clients: [{ os: 'windows' }, { os: 'macos' }] });
    expect(await status()).toMatchObject({ latestVersion: '0.2.0', latestVersionUsers: 1 });

    // 그 뒤로 Mac과 member의 PC는 알리지 않는다. 30일이 되기 직전까지는 남아 있다.
    world.ctx.clock.advance(20 * DAY - 1);
    expect((await clientsOf())?.clients).toHaveLength(2);
    world.ctx.clock.advance(1);
    expect(await clientsOf()).toMatchObject({
      outdated: false,
      clients: [{ os: 'windows', version: '0.1.13', outdated: false }],
    });
    expect(await status()).toMatchObject({ latestVersion: '0.1.13', latestVersionUsers: 1 });

    world.ctx.clock.advance(30 * DAY);
    expect(await clientsOf()).toMatchObject({ outdated: false, clients: [] });
    expect(await status()).toMatchObject({ latestVersion: null, latestVersionUsers: 0 });
    // 기록은 지우지 않는다: 다시 알리면 돌아온다.
    expect(versionRows()).toHaveLength(3);
  });

  test('an empty server reports no latest version', async () => {
    expect(await status()).toEqual({ teamCount: 0, userCount: 3, latestVersion: null, latestVersionUsers: 0 });
  });

  test('the operator gets no extra reach into a team: team routes still answer NOT_IN_TEAM', async () => {
    await createTeamWithAdmin(world.ctx, 'U0000AAAA', 'admin_1', '디리팀');
    for (const url of ['/teams/mine', '/welfare/overview', '/board/posts', '/assets/overview']) {
      const result = await call<TeamDto>(world.ctx, 'GET', url, { token: world.operator.token });
      expect([url, result.body.success]).toEqual([url, false]);
    }
  });
});
