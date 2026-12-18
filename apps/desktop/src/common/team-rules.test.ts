import type { TeamDto, TeamMemberDto } from '@deeri/shared';
import { describe, expect, it } from 'vitest';
import {
  joinRequestCount,
  leaveMessage,
  leavePlan,
  leaveRequest,
  requestBadge,
  WELFARE_GOES_WITH_ADMIN_NOTE,
  WELFARE_RETURNS_TO_ADMIN_NOTE,
} from './team-rules';

const CHARACTER = { body: 0, hat: 0, face: 0, neck: 0 };
const member = (id: string, role: 'admin' | 'member' = 'member', welfareManager = false): TeamMemberDto => ({
  id,
  nickname: `nick_${id}`,
  name: '홍길동',
  slackId: 'U0AAAAAA1',
  role,
  welfareManager,
  assetManager: false, parkingManager: false, weeklyReportManager: false,
  character: CHARACTER,
  joinedAt: '2026-12-08T00:00:00.000Z',
});
const request = (userId: string) => ({
  userId,
  nickname: `nick_${userId}`,
  slackId: 'U0BBBBBB2',
  character: CHARACTER,
  requestedAt: '2026-12-08T00:00:00.000Z',
});
const team = (members: TeamMemberDto[], requests: string[] = []): TeamDto => ({
  id: 't1',
  department: '보안연구소',
  name: '디자인팀',
  code: 'ABC234',
  members,
  joinRequests: requests.map(request),
});

describe('leavePlan', () => {
  it('lets a member simply leave', () => {
    expect(leavePlan(team([member('a', 'admin'), member('me')]), 'me')).toEqual({
      kind: 'member',
      welfareManager: false,
    });
  });

  it('remembers that the leaving member or admin is the welfare manager', () => {
    expect(leavePlan(team([member('a', 'admin'), member('me', 'member', true)]), 'me')).toEqual({
      kind: 'member',
      welfareManager: true,
    });
    expect(leavePlan(team([member('me', 'admin', true), member('b')]), 'me')).toMatchObject({
      kind: 'successor',
      welfareManager: true,
    });
    expect(leavePlan(team([member('me', 'admin'), member('b', 'member', true)]), 'me')).toMatchObject({
      kind: 'successor',
      welfareManager: false,
    });
  });

  it('makes an admin with other members choose a successor from exactly those members', () => {
    const plan = leavePlan(team([member('me', 'admin'), member('b'), member('c')]), 'me');

    expect(plan.kind).toBe('successor');
    expect(plan.kind === 'successor' && plan.candidates.map((candidate) => candidate.id)).toEqual(['b', 'c']);
  });

  it('warns a sole admin that the team will be deleted', () => {
    expect(leavePlan(team([member('me', 'admin')]), 'me')).toEqual({ kind: 'dissolve' });
  });

  it('ignores pending join requests: a sole admin with requests still dissolves the team', () => {
    expect(leavePlan(team([member('me', 'admin')], ['x', 'y']), 'me')).toEqual({ kind: 'dissolve' });
  });

  it('treats someone missing from the member list as a plain member', () => {
    expect(leavePlan(team([member('a', 'admin')]), 'me')).toEqual({ kind: 'member', welfareManager: false });
  });
});

describe('leaveMessage', () => {
  it('uses the wording for each case', () => {
    expect(leaveMessage({ kind: 'member', welfareManager: false }, '디자인팀')).toBe('디자인팀 팀에서 나갈까요?');
    expect(leaveMessage({ kind: 'successor', candidates: [member('b')], welfareManager: false }, '디자인팀')).toBe(
      '관리자를 넘겨받을 팀원을 고르세요. 넘긴 뒤 팀에서 나갑니다.',
    );
    expect(leaveMessage({ kind: 'dissolve' }, '디자인팀')).toBe(
      '팀원이 없어서 나가면 디자인팀 팀이 삭제됩니다. 되돌릴 수 없습니다.',
    );
  });
});

describe('leaveMessage for a welfare manager', () => {
  it('adds a line that the role goes back to the team admin when a member leaves', () => {
    expect(leaveMessage({ kind: 'member', welfareManager: true }, '디자인팀')).toBe(
      `디자인팀 팀에서 나갈까요?\n${WELFARE_RETURNS_TO_ADMIN_NOTE}`,
    );
  });

  it('adds a line that the successor gets both roles when the admin is also the welfare manager', () => {
    expect(leaveMessage({ kind: 'successor', candidates: [member('b')], welfareManager: true }, '디자인팀')).toBe(
      `관리자를 넘겨받을 팀원을 고르세요. 넘긴 뒤 팀에서 나갑니다.\n${WELFARE_GOES_WITH_ADMIN_NOTE}`,
    );
  });
});

describe('leaveRequest', () => {
  const successorPlan = leavePlan(team([member('me', 'admin'), member('b'), member('c')]), 'me');

  it('sends an empty body for a member and for a sole admin', () => {
    expect(leaveRequest({ kind: 'member', welfareManager: false }, null)).toEqual({});
    expect(leaveRequest({ kind: 'dissolve' }, null)).toEqual({});
  });

  it('never sends a successor when none is needed, even if one was left selected', () => {
    expect(leaveRequest({ kind: 'member', welfareManager: true }, 'b')).toEqual({});
  });

  it('cannot be sent until a successor is chosen', () => {
    expect(leaveRequest(successorPlan, null)).toBeNull();
  });

  it('sends the chosen successor', () => {
    expect(leaveRequest(successorPlan, 'c')).toEqual({ successorId: 'c' });
  });

  it('rejects a successor who is not (or no longer) another member, including myself', () => {
    expect(leaveRequest(successorPlan, 'gone')).toBeNull();
    expect(leaveRequest(successorPlan, 'me')).toBeNull();
  });
});

describe('joinRequestCount', () => {
  it('counts pending requests for the admin', () => {
    expect(joinRequestCount(team([member('me', 'admin'), member('b')], ['x', 'y', 'z']), 'me')).toBe(3);
  });

  it('is 0 for a member even if the list is filled, and 0 with no requests', () => {
    expect(joinRequestCount(team([member('a', 'admin'), member('me')], ['x']), 'me')).toBe(0);
    expect(joinRequestCount(team([member('me', 'admin')]), 'me')).toBe(0);
  });
});

describe('requestBadge', () => {
  it('shows nothing for zero, negative or broken counts', () => {
    expect(requestBadge(0)).toBeNull();
    expect(requestBadge(-2)).toBeNull();
    expect(requestBadge(Number.NaN)).toBeNull();
  });

  it('shows the number, capped at 99+', () => {
    expect(requestBadge(1)).toBe('1');
    expect(requestBadge(5)).toBe('5');
    expect(requestBadge(99)).toBe('99');
    expect(requestBadge(100)).toBe('99+');
  });
});
