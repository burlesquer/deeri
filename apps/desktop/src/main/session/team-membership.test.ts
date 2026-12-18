import type { TeamDto, UserDto } from '@deeri/shared';
import { describe, expect, it } from 'vitest';
import { withTeam } from './team-membership';

const CHARACTER = { body: 0, hat: 0, face: 0, neck: 0 };
const USER: UserDto = { id: 'u1', loginId: 'deekee', nickname: '디키', name: '홍길동', slackId: 'U012AB3CD', character: CHARACTER, team: null, pendingJoin: null, operator: false };
const member = (id: string, role: 'admin' | 'member', welfareManager = false, assetManager = false) => ({
  id,
  nickname: id,
  name: '홍길동',
  slackId: 'U0AAAAAA1',
  role,
  welfareManager,
  assetManager,
  parkingManager: false,
  weeklyReportManager: false,
  character: CHARACTER,
  joinedAt: '2026-12-08T00:00:00.000Z',
});
const TEAM: TeamDto = { id: 't1', department: '보안연구소', name: '디자인팀', code: 'ABC234', members: [member('u9', 'admin'), member('u1', 'member')], joinRequests: [] };

describe('withTeam', () => {
  it('fills in the team with my role from the member list', () => {
    expect(withTeam(USER, TEAM).team).toEqual({
      id: 't1',
      department: '보안연구소',
      name: '디자인팀',
      code: 'ABC234',
      role: 'member',
      welfareManager: false,
      assetManager: false, parkingManager: false, weeklyReportManager: false,
    });
  });

  it('makes the creator an admin and carries the welfare manager flag', () => {
    const created: TeamDto = { ...TEAM, members: [member('u1', 'admin', true)] };

    expect(withTeam(USER, created).team).toMatchObject({ role: 'admin', welfareManager: true, assetManager: false, parkingManager: false, weeklyReportManager: false });
  });

  it('carries the asset manager flag', () => {
    const assigned: TeamDto = { ...TEAM, members: [member('u9', 'admin'), member('u1', 'member', false, true)] };

    expect(withTeam(USER, assigned).team).toMatchObject({ role: 'member', welfareManager: false, assetManager: true, parkingManager: false, weeklyReportManager: false });
  });

  it('carries the weekly report manager flag', () => {
    const assigned: TeamDto = { ...TEAM, members: [member('u9', 'admin'), { ...member('u1', 'member'), weeklyReportManager: true }] };

    expect(withTeam(USER, assigned).team).toMatchObject({ role: 'member', parkingManager: false, weeklyReportManager: true });
  });

  it('leaves the user unchanged, without mutating it, when they are not in the list', () => {
    const others: TeamDto = { ...TEAM, members: [member('u9', 'admin')] };

    expect(withTeam(USER, others)).toBe(USER);
    expect(USER.team).toBeNull();
  });
});
