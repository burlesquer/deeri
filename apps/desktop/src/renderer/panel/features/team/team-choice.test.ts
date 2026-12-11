import { describe, expect, it } from 'vitest';
import { maskedCodeLabel, normalizeTeamCode, TEAM_MODE_LABELS, TEAM_MODES } from './team-choice';

describe('team choice', () => {
  it('keeps department-or-team search and typed code as separate ways to request, then creating', () => {
    expect(TEAM_MODES.map((mode) => TEAM_MODE_LABELS[mode])).toEqual([
      '부서·팀 찾기',
      '팀 코드로 요청',
      '새 팀 만들기',
    ]);
  });
});

describe('normalizeTeamCode', () => {
  it('trims and upper-cases a typed code', () => {
    expect(normalizeTeamCode(' abc234 ')).toBe('ABC234');
  });

  it.each(['', 'ABC23', 'ABC2345', 'ABC10O', 'ABC-23', 'AB****'])('rejects the malformed code "%s"', (raw) => {
    expect(normalizeTeamCode(raw)).toBeNull();
  });
});

describe('maskedCodeLabel', () => {
  it('reads out only the part the server left visible', () => {
    expect(maskedCodeLabel('K5****')).toBe('팀 코드 K5로 시작');
  });

  it('says the code is private when nothing is visible', () => {
    expect(maskedCodeLabel('******')).toBe('팀 코드 비공개');
    expect(maskedCodeLabel('')).toBe('팀 코드 비공개');
  });
});
