import { describe, expect, it } from 'vitest';
import { ledgerFileName, sanitizeFileName, sanitizeFileNamePart } from './file-name';

const FALLBACK = '복리후생비.xlsx';

describe('sanitizeFileNamePart', () => {
  it('replaces characters Windows does not allow in a file name', () => {
    expect(sanitizeFileNamePart('a<b>c:d"e/f\\g|h?i*j')).toBe('a_b_c_d_e_f_g_h_i_j');
  });

  it('removes control characters and trims dots and spaces at the ends', () => {
    expect(sanitizeFileNamePart(' ..디자인\u0000팀\u001f. ')).toBe('디자인_팀_');
  });

  it('collapses runs of whitespace', () => {
    expect(sanitizeFileNamePart('디자인   1  팀')).toBe('디자인 1 팀');
  });
});

describe('sanitizeFileName', () => {
  it('keeps an ordinary server file name as it is', () => {
    expect(sanitizeFileName('2026년_1월_보안연구소_복리후생비.xlsx', FALLBACK)).toBe('2026년_1월_보안연구소_복리후생비.xlsx');
  });

  it('drops any directory part so the name cannot escape the chosen folder', () => {
    expect(sanitizeFileName('../../Startup/evil.xlsx', FALLBACK)).toBe('evil.xlsx');
    expect(sanitizeFileName('C:\\Windows\\System32\\evil.xlsx', FALLBACK)).toBe('evil.xlsx');
  });

  it('forces the .xlsx extension', () => {
    expect(sanitizeFileName('report.exe', FALLBACK)).toBe('report.exe.xlsx');
    expect(sanitizeFileName('report', FALLBACK)).toBe('report.xlsx');
    expect(sanitizeFileName('REPORT.XLSX', FALLBACK)).toBe('REPORT.xlsx');
  });

  it('falls back when nothing usable is left', () => {
    expect(sanitizeFileName('', FALLBACK)).toBe(FALLBACK);
    expect(sanitizeFileName('...', FALLBACK)).toBe(FALLBACK);
    expect(sanitizeFileName('/', FALLBACK)).toBe(FALLBACK);
    expect(sanitizeFileName('.xlsx', FALLBACK)).toBe(FALLBACK);
  });

  it('defuses reserved device names', () => {
    expect(sanitizeFileName('CON.xlsx', FALLBACK)).toBe('_CON.xlsx');
    expect(sanitizeFileName('lpt1', FALLBACK)).toBe('_lpt1.xlsx');
  });

  it('limits the length of the name', () => {
    const name = sanitizeFileName(`${'가'.repeat(300)}.xlsx`, FALLBACK);

    expect(name.endsWith('.xlsx')).toBe(true);
    expect(name.length).toBeLessThanOrEqual(105);
  });
});

describe('ledgerFileName', () => {
  it('follows {YYYY}년_{M}월_{부서명}_{팀명}_복리후생비.xlsx without padding the month', () => {
    expect(ledgerFileName('2026-11', { department: '텝섹', name: '보안연구소' })).toBe('2026년_11월_텝섹_보안연구소_복리후생비.xlsx');
    expect(ledgerFileName('2026-01', { department: '텝섹', name: '보안연구소' })).toBe('2026년_1월_텝섹_보안연구소_복리후생비.xlsx');
  });

  it('leaves the department out when it is empty', () => {
    expect(ledgerFileName('2026-03', { department: '', name: '디자인팀' })).toBe('2026년_3월_디자인팀_복리후생비.xlsx');
    expect(ledgerFileName('2026-12', { department: '   ', name: '보안연구소' })).toBe('2026년_12월_보안연구소_복리후생비.xlsx');
    expect(ledgerFileName('2026-12', { department: null, name: '보안연구소' })).toBe('2026년_12월_보안연구소_복리후생비.xlsx');
    expect(ledgerFileName('2026-12', { name: '보안연구소' })).toBe('2026년_12월_보안연구소_복리후생비.xlsx');
  });

  it('cleans the department and team names', () => {
    expect(ledgerFileName('2026-12', { department: 'A/B', name: 'R&D / 1팀' })).toBe('2026년_12월_A_B_R&D _ 1팀_복리후생비.xlsx');
    expect(ledgerFileName('2026-12', { department: '///', name: '디자인팀' })).toBe('2026년_12월_디자인팀_복리후생비.xlsx');
  });

  it('still makes a name when the team is unknown or its name has nothing usable', () => {
    expect(ledgerFileName('2026-12', { department: '', name: '///' })).toBe('2026년_12월_팀_복리후생비.xlsx');
    expect(ledgerFileName('2026-12', null)).toBe('2026년_12월_팀_복리후생비.xlsx');
  });
});
