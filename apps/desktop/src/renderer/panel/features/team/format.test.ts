import { describe, expect, it } from 'vitest';
import { assetAssignConfirmMessage, memberRoleLabel, parkingAssignConfirmMessage, reportAssignConfirmMessage, SHORT_ROLE_LABELS, transferConfirmMessage, welfareAssignConfirmMessage } from './format';

const roles = (role: 'admin' | 'member', welfareManager = false, assetManager = false, parkingManager = false, weeklyReportManager = false) => ({
  role,
  welfareManager,
  assetManager,
  parkingManager,
  weeklyReportManager,
});

describe('memberRoleLabel', () => {
  it('names the team admin and the welfare manager, together when one person is both', () => {
    expect(memberRoleLabel(roles('admin'))).toBe('관리자');
    expect(memberRoleLabel(roles('member', true))).toBe('복후비 관리자');
    expect(memberRoleLabel(roles('admin', true))).toBe('관리자, 복후비 관리자');
  });

  it('names the asset manager last, in the order the armbands are worn', () => {
    expect(memberRoleLabel(roles('member', false, true))).toBe('자산 관리자');
    expect(memberRoleLabel(roles('admin', false, true))).toBe('관리자, 자산 관리자');
    expect(memberRoleLabel(roles('member', true, true))).toBe('복후비 관리자, 자산 관리자');
    expect(memberRoleLabel(roles('admin', true, true))).toBe('관리자, 복후비 관리자, 자산 관리자');
  });

  it('has no label for an ordinary member', () => {
    expect(memberRoleLabel(roles('member'))).toBeNull();
  });
});

describe('welfareAssignConfirmMessage', () => {
  it('asks before assigning, and says who steps down when someone else holds the role', () => {
    expect(welfareAssignConfirmMessage('김철수', null)).toBe('김철수님을 복후비 관리자로 지정할까요?');
    expect(welfareAssignConfirmMessage('김철수', '디키')).toBe(
      '김철수님을 복후비 관리자로 지정할까요?\n지금 맡고 있는 디키님은 복후비 관리자에서 내려옵니다.',
    );
  });

  it('asks the same way for the asset manager', () => {
    expect(assetAssignConfirmMessage('김철수', null)).toBe('김철수님을 자산 관리자로 지정할까요?');
    expect(assetAssignConfirmMessage('김철수', '디키')).toBe(
      '김철수님을 자산 관리자로 지정할까요?\n지금 맡고 있는 디키님은 자산 관리자에서 내려옵니다.',
    );
  });

  it('keeps the admin transfer wording unchanged', () => {
    expect(transferConfirmMessage('김철수')).toBe('김철수님에게 관리자를 넘길까요? 넘긴 뒤에는 되돌릴 수 없습니다.');
  });
});

describe('parking manager', () => {
  it('comes last in the role label', () => {
    expect(memberRoleLabel(roles('member', false, false, true))).toBe('주차 관리자');
    expect(memberRoleLabel(roles('admin', true, true, true))).toBe('관리자, 복후비 관리자, 자산 관리자, 주차 관리자');
  });

  it('tells who steps down when the role moves', () => {
    expect(parkingAssignConfirmMessage('디키', null)).toBe('디키님을 주차 관리자로 지정할까요?');
    expect(parkingAssignConfirmMessage('디키', '루피')).toContain('루피님은 주차 관리자에서 내려옵니다.');
  });
});

describe('weekly report manager', () => {
  it('comes last in the role label', () => {
    expect(memberRoleLabel(roles('member', false, false, false, true))).toBe('주간보고서 관리자');
    expect(memberRoleLabel(roles('admin', true, true, true, true))).toBe(
      '관리자, 복후비 관리자, 자산 관리자, 주차 관리자, 주간보고서 관리자',
    );
  });

  it('goes by a short name next to its badge', () => {
    expect(SHORT_ROLE_LABELS.report).toBe('주간보고');
  });

  it('tells who steps down when the role moves', () => {
    expect(reportAssignConfirmMessage('디키', null)).toBe('디키님을 주간보고서 관리자로 지정할까요?');
    expect(reportAssignConfirmMessage('디키', '루피')).toBe(
      '디키님을 주간보고서 관리자로 지정할까요?\n지금 맡고 있는 루피님은 주간보고서 관리자에서 내려옵니다.',
    );
  });
});
