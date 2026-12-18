import type { TeamMemberDto } from '@deeri/shared';
import { describe, expect, it } from 'vitest';
import { isTeamAdmin, MEMBER_ACTION_COPY, MEMBER_ACTION_KINDS, memberActionMessage, memberActions } from './member-actions';

const CHARACTER = { body: 0, hat: 0, face: 0, neck: 0 };
const member = (id: string, roles: Partial<Pick<TeamMemberDto, 'role' | 'welfareManager' | 'assetManager' | 'parkingManager' | 'weeklyReportManager'>> = {}): TeamMemberDto => ({
  id,
  nickname: `${id}닉`,
  name: null,
  slackId: 'U0AAAAAA1',
  role: 'member',
  welfareManager: false,
  assetManager: false,
  parkingManager: false,
  weeklyReportManager: false,
  character: CHARACTER,
  joinedAt: '2026-12-08T00:00:00.000Z',
  ...roles,
});
const ADMIN = { id: 'me', isAdmin: true };

describe('isTeamAdmin', () => {
  const members = [member('boss', { role: 'admin' }), member('me')];

  it('reads my role from the member list', () => {
    expect(isTeamAdmin({ members }, 'boss')).toBe(true);
    expect(isTeamAdmin({ members }, 'me')).toBe(false);
    expect(isTeamAdmin({ members }, 'stranger')).toBe(false);
  });
});

describe('memberActions', () => {
  it('offers nothing to someone who is not the team admin', () => {
    const viewer = { id: 'me', isAdmin: false };

    expect(memberActions(viewer, member('other'))).toEqual([]);
    expect(memberActions(viewer, member('me'))).toEqual([]);
    // 복후비·자산 관리자여도 팀 관리자가 아니면 지정할 수 없다.
    expect(memberActions(viewer, member('me', { welfareManager: true, assetManager: true }))).toEqual([]);
  });

  it('offers the admin all five for an ordinary member, in a fixed order', () => {
    expect(memberActions(ADMIN, member('other'))).toEqual(['transfer', 'welfare', 'asset', 'parking', 'report']);
    expect(MEMBER_ACTION_KINDS).toEqual(['transfer', 'welfare', 'asset', 'parking', 'report']);
  });

  it('never offers to transfer the admin role to the admin themself', () => {
    expect(memberActions(ADMIN, member('me', { role: 'admin' }))).toEqual(['welfare', 'asset', 'parking', 'report']);
  });

  it('hides an assignment the member already holds', () => {
    expect(memberActions(ADMIN, member('other', { welfareManager: true }))).toEqual(['transfer', 'asset', 'parking', 'report']);
    expect(memberActions(ADMIN, member('other', { assetManager: true }))).toEqual(['transfer', 'welfare', 'parking', 'report']);
    expect(memberActions(ADMIN, member('other', { parkingManager: true }))).toEqual(['transfer', 'welfare', 'asset', 'report']);
    expect(memberActions(ADMIN, member('other', { weeklyReportManager: true }))).toEqual(['transfer', 'welfare', 'asset', 'parking']);
    expect(memberActions(ADMIN, member('other', { welfareManager: true, assetManager: true, parkingManager: true, weeklyReportManager: true }))).toEqual(['transfer']);
  });

  it('leaves nothing for an admin who already holds every manager role', () => {
    expect(memberActions(ADMIN, member('me', { role: 'admin', welfareManager: true, assetManager: true, parkingManager: true, weeklyReportManager: true }))).toEqual([]);
  });

  it('has no way to remove a member', () => {
    const labels = MEMBER_ACTION_KINDS.map((kind) => MEMBER_ACTION_COPY[kind].button);

    expect(labels).toEqual(['관리자 양도', '복후비 지정', '자산 지정', '주차 지정', '주간보고 지정']);
  });
});

describe('MEMBER_ACTION_COPY', () => {
  it('names each confirm dialog and its button', () => {
    expect(MEMBER_ACTION_COPY.transfer).toMatchObject({ title: '관리자 양도', confirmLabel: '양도' });
    expect(MEMBER_ACTION_COPY.welfare).toMatchObject({ title: '복후비 관리자 지정', confirmLabel: '지정' });
    expect(MEMBER_ACTION_COPY.asset).toMatchObject({ title: '자산 관리자 지정', confirmLabel: '지정' });
    expect(MEMBER_ACTION_COPY.report).toMatchObject({ title: '주간보고서 관리자 지정', confirmLabel: '지정' });
  });

  it('describes each button with the member it acts on', () => {
    expect(MEMBER_ACTION_COPY.transfer.describe('준')).toBe('준님에게 관리자 양도');
    expect(MEMBER_ACTION_COPY.welfare.describe('준')).toBe('준님을 복후비 관리자로 지정');
    expect(MEMBER_ACTION_COPY.asset.describe('준')).toBe('준님을 자산 관리자로 지정');
    expect(MEMBER_ACTION_COPY.report.describe('준')).toBe('준님을 주간보고서 관리자로 지정');
  });
});

describe('memberActionMessage', () => {
  const members = [
    member('boss', { role: 'admin', assetManager: true }),
    member('kim', { welfareManager: true }),
    member('park'),
  ];

  it('reuses the transfer wording', () => {
    expect(memberActionMessage('transfer', 'park닉', members)).toBe('park닉님에게 관리자를 넘길까요? 넘긴 뒤에는 되돌릴 수 없습니다.');
  });

  it('says who steps down from the welfare manager role', () => {
    expect(memberActionMessage('welfare', 'park닉', members)).toBe(
      'park닉님을 복후비 관리자로 지정할까요?\n지금 맡고 있는 kim닉님은 복후비 관리자에서 내려옵니다.',
    );
  });

  it('says who steps down from the asset manager role', () => {
    expect(memberActionMessage('asset', 'park닉', members)).toBe(
      'park닉님을 자산 관리자로 지정할까요?\n지금 맡고 있는 boss닉님은 자산 관리자에서 내려옵니다.',
    );
  });

  it('says who steps down from the weekly report manager role', () => {
    const team = [member('boss', { role: 'admin', weeklyReportManager: true }), member('park')];

    expect(memberActionMessage('report', 'park닉', team)).toBe(
      'park닉님을 주간보고서 관리자로 지정할까요?\n지금 맡고 있는 boss닉님은 주간보고서 관리자에서 내려옵니다.',
    );
  });

  it('only asks when nobody holds the role yet', () => {
    const nobody = [member('boss', { role: 'admin' }), member('park')];

    expect(memberActionMessage('welfare', 'park닉', nobody)).toBe('park닉님을 복후비 관리자로 지정할까요?');
    expect(memberActionMessage('asset', 'park닉', nobody)).toBe('park닉님을 자산 관리자로 지정할까요?');
  });
});
