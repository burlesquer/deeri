import { describe, expect, it } from 'vitest';
import {
  isTeamInfoUnchanged,
  memberLabel,
  needsDepartment,
  teamInfoErrors,
  teamInfoRequest,
  teamLabel,
} from './team-info';

describe('teamLabel', () => {
  it('shows the department before the team name', () => {
    expect(teamLabel({ department: '보안연구소', name: '플랫폼팀' })).toBe('보안연구소 · 플랫폼팀');
  });

  it('shows only the team name for a team created before departments', () => {
    expect(teamLabel({ department: '', name: '플랫폼팀' })).toBe('플랫폼팀');
    expect(teamLabel({ department: '   ', name: '플랫폼팀' })).toBe('플랫폼팀');
  });
});

describe('memberLabel', () => {
  it('adds the real name after the nickname when there is one', () => {
    expect(memberLabel({ nickname: '디키', name: '홍길동' })).toBe('디키 (홍길동)');
  });

  it('shows only the nickname when the name is missing', () => {
    expect(memberLabel({ nickname: '디키', name: null })).toBe('디키');
    expect(memberLabel({ nickname: '디키', name: '  ' })).toBe('디키');
  });
});

describe('needsDepartment', () => {
  it('asks only the admin of a team without a department', () => {
    expect(needsDepartment({ department: '' }, true)).toBe(true);
    expect(needsDepartment({ department: '' }, false)).toBe(false);
    expect(needsDepartment({ department: '보안연구소' }, true)).toBe(false);
  });
});

describe('teamInfoErrors / teamInfoRequest', () => {
  it('accepts a department and a team name, trimmed', () => {
    const form = { department: ' 보안연구소 ', name: ' 플랫폼팀 ' };

    expect(teamInfoErrors(form)).toEqual({});
    expect(teamInfoRequest(form)).toEqual({ department: '보안연구소', name: '플랫폼팀' });
  });

  it('reports each field on its own, in Korean', () => {
    const errors = teamInfoErrors({ department: '', name: '가' });

    expect(Object.keys(errors).sort()).toEqual(['department', 'name']);
    expect(errors.department).toMatch(/[가-힣]/);
    expect(errors.name).toMatch(/[가-힣]/);
    expect(teamInfoRequest({ department: '', name: '가' })).toBeNull();
  });

  it('requires the department even when the team name is fine', () => {
    expect(Object.keys(teamInfoErrors({ department: ' ', name: '플랫폼팀' }))).toEqual(['department']);
    expect(Object.keys(teamInfoErrors({ department: '가'.repeat(31), name: '플랫폼팀' }))).toEqual(['department']);
  });
});

describe('isTeamInfoUnchanged', () => {
  const current = { department: '보안연구소', name: '플랫폼팀' };

  it('ignores surrounding spaces', () => {
    expect(isTeamInfoUnchanged({ department: ' 보안연구소', name: '플랫폼팀 ' }, current)).toBe(true);
  });

  it('notices a change in either field', () => {
    expect(isTeamInfoUnchanged({ ...current, department: '연구소' }, current)).toBe(false);
    expect(isTeamInfoUnchanged({ ...current, name: '보안팀' }, current)).toBe(false);
    expect(isTeamInfoUnchanged(current, { department: '', name: '플랫폼팀' })).toBe(false);
  });
});
