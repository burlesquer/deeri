import type { TeamDto, TeamMemberDto, UserDto } from '@deeri/shared';
import { describe, expect, it } from 'vitest';
import {
  CURRENT_PASSWORD_REQUIRED_MESSAGE,
  DELETE_CONFIRM_WORD,
  PASSWORD_MISMATCH_MESSAGE,
  SAME_PROFILE_MESSAGE,
  SAME_PASSWORD_MESSAGE,
  deleteNotice,
  deletePlan,
  deleteRequest,
  profileChangeErrors,
  profileFormOf,
  passwordChangeErrors,
} from './account-rules';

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
const team = (members: TeamMemberDto[], id = 't1'): TeamDto => ({
  id,
  department: '보안연구소',
  name: '디자인팀',
  code: 'ABC234',
  members,
  joinRequests: [],
});
const user = (role: 'admin' | 'member' | null, pendingTeam: string | null = null): UserDto => ({
  id: 'me',
  loginId: 'deekee',
  nickname: '디키',
  name: '홍길동',
  slackId: 'U012AB3CD',
  character: CHARACTER,
  team: role ? { id: 't1', department: '보안연구소', name: '디자인팀', code: 'ABC234', role, welfareManager: false, assetManager: false, parkingManager: false, weeklyReportManager: false } : null,
  pendingJoin: pendingTeam ? { teamId: 't9', teamDepartment: '보안연구소', teamName: pendingTeam, requestedAt: '2026-12-08T00:00:00.000Z' } : null,
  operator: false,
});
const READY = { currentPassword: 'password1', confirmWord: DELETE_CONFIRM_WORD, successorId: null };

describe('profileChangeErrors', () => {
  const current = { nickname: '디키', name: '홍길동' };

  it('accepts a new nickname or a new name', () => {
    expect(profileChangeErrors({ nickname: '새이름', name: '홍길동' }, current)).toEqual({});
    expect(profileChangeErrors({ nickname: '디키', name: '홍길순' }, current)).toEqual({});
    expect(profileChangeErrors({ nickname: '가'.repeat(12), name: 'Gil-dong Hong' }, current)).toEqual({});
  });

  it('reports each field with the shared Korean message', () => {
    expect(profileChangeErrors({ nickname: '   ', name: '홍길동' }, current)).toEqual({ nickname: '닉네임을 입력해 주세요.' });
    expect(profileChangeErrors({ nickname: '가'.repeat(13), name: '홍길동' }, current).nickname).toBe(
      '닉네임은 12자 이하여야 합니다.',
    );
    expect(profileChangeErrors({ nickname: '디키', name: '홍' }, current)).toEqual({ name: '이름은 2자 이상이어야 합니다.' });
    expect(Object.keys(profileChangeErrors({ nickname: '', name: '' }, current)).sort()).toEqual(['name', 'nickname']);
  });

  it('rejects a form that changes nothing, ignoring surrounding spaces', () => {
    expect(profileChangeErrors({ nickname: ' 디키 ', name: ' 홍길동 ' }, current)).toEqual({ nickname: SAME_PROFILE_MESSAGE });
  });

  it('lets a user without a name keep the nickname and only add the name', () => {
    const unnamed = { nickname: '디키', name: null };

    expect(profileFormOf(unnamed)).toEqual({ nickname: '디키', name: '' });
    expect(profileChangeErrors({ nickname: '디키', name: '홍길동' }, unnamed)).toEqual({});
    expect(Object.keys(profileChangeErrors(profileFormOf(unnamed), unnamed))).toEqual(['name']);
  });
});

describe('passwordChangeErrors', () => {
  it('passes when the new password is valid, different and confirmed', () => {
    expect(passwordChangeErrors({ currentPassword: 'old-pass-1', newPassword: 'new-pass-1', confirm: 'new-pass-1' })).toEqual({});
  });

  it('reports every problem at once', () => {
    expect(passwordChangeErrors({ currentPassword: '', newPassword: 'short', confirm: 'other' })).toEqual({
      currentPassword: CURRENT_PASSWORD_REQUIRED_MESSAGE,
      newPassword: '비밀번호는 8자 이상이어야 합니다.',
      confirm: PASSWORD_MISMATCH_MESSAGE,
    });
  });

  it('rejects reusing the current password', () => {
    expect(
      passwordChangeErrors({ currentPassword: 'same-pass-1', newPassword: 'same-pass-1', confirm: 'same-pass-1' }),
    ).toEqual({ newPassword: SAME_PASSWORD_MESSAGE });
  });
});

describe('deletePlan', () => {
  it('is "none" without a team, whether or not a join request is pending', () => {
    expect(deletePlan(user(null), null)).toEqual({ kind: 'none' });
    expect(deletePlan(user(null, '개발팀'), null)).toEqual({ kind: 'none' });
  });

  it('is "unknown" until the member list of my own team has arrived', () => {
    expect(deletePlan(user('admin'), null)).toEqual({ kind: 'unknown' });
    expect(deletePlan(user('admin'), team([member('me', 'admin')], 'other'))).toEqual({ kind: 'unknown' });
  });

  it('follows the three leave cases', () => {
    expect(deletePlan(user('member'), team([member('a', 'admin'), member('me')]))).toEqual({
      kind: 'member',
      welfareManager: false,
    });
    expect(deletePlan(user('admin'), team([member('me', 'admin')]))).toEqual({ kind: 'dissolve' });
    const plan = deletePlan(user('admin'), team([member('me', 'admin'), member('b')]));
    expect(plan.kind === 'successor' && plan.candidates.map((candidate) => candidate.id)).toEqual(['b']);
  });
});

describe('deleteNotice', () => {
  it('says nothing to someone without a team, a plain member, or while the case is unknown', () => {
    expect(deleteNotice({ kind: 'none' }, user(null))).toBeNull();
    expect(deleteNotice({ kind: 'none' }, user(null, '개발팀'))).toBeNull();
    expect(deleteNotice({ kind: 'member', welfareManager: false }, user('member'))).toBeNull();
    expect(deleteNotice({ kind: 'unknown' }, user('admin'))).toBeNull();
  });

  it('tells an admin with members to pick a successor', () => {
    expect(deleteNotice({ kind: 'successor', candidates: [member('b')], welfareManager: false }, user('admin'))).toBe(
      '관리자입니다. 탈퇴하려면 관리자를 넘겨받을 팀원을 골라야 합니다.',
    );
  });

  it('tells a welfare manager who is a plain member that the role goes back to the team admin', () => {
    expect(deleteNotice({ kind: 'member', welfareManager: true }, user('member'))).toBe(
      '복후비 관리자입니다. 탈퇴하면 맡고 있던 복후비 관리자는 팀 관리자에게 돌아갑니다.',
    );
  });

  it('tells an admin who is also the welfare manager that the successor gets both', () => {
    expect(deleteNotice({ kind: 'successor', candidates: [member('b')], welfareManager: true }, user('admin'))).toBe(
      '관리자입니다. 탈퇴하려면 관리자를 넘겨받을 팀원을 골라야 합니다.\n복후비 관리자도 넘겨받는 팀원에게 함께 넘어갑니다.',
    );
  });

  it('tells a sole admin that the team is deleted too, by name', () => {
    expect(deleteNotice({ kind: 'dissolve' }, user('admin'))).toBe('관리자입니다. 탈퇴하면 보안연구소 · 디자인팀 팀도 함께 삭제됩니다.');
  });
});

describe('deleteRequest (the final button is enabled only when this is not null)', () => {
  it('needs both the password and the exact confirm word', () => {
    expect(deleteRequest({ kind: 'none' }, { ...READY, currentPassword: '' })).toBeNull();
    expect(deleteRequest({ kind: 'none' }, { ...READY, confirmWord: '' })).toBeNull();
    expect(deleteRequest({ kind: 'none' }, { ...READY, confirmWord: '탈퇴합니다' })).toBeNull();
    expect(deleteRequest({ kind: 'none' }, READY)).toEqual({ currentPassword: 'password1' });
  });

  it('sends the password untouched and tolerates spaces around the confirm word', () => {
    expect(
      deleteRequest({ kind: 'member', welfareManager: false }, { ...READY, currentPassword: ' pw with spaces ', confirmWord: ' 탈퇴 ' }),
    ).toEqual({
      currentPassword: ' pw with spaces ',
    });
  });

  it('never allows deletion while the team case is unknown', () => {
    expect(deleteRequest({ kind: 'unknown' }, READY)).toBeNull();
  });

  it('makes an admin with members pick one of the current members', () => {
    const plan = { kind: 'successor' as const, candidates: [member('b'), member('c')], welfareManager: false };

    expect(deleteRequest(plan, READY)).toBeNull();
    expect(deleteRequest(plan, { ...READY, successorId: 'gone' })).toBeNull();
    expect(deleteRequest(plan, { ...READY, successorId: 'c' })).toEqual({ currentPassword: 'password1', successorId: 'c' });
  });

  it('sends no successor for a member or a sole admin even if one was left selected', () => {
    expect(deleteRequest({ kind: 'dissolve' }, { ...READY, successorId: 'b' })).toEqual({ currentPassword: 'password1' });
  });
});
