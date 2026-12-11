import { describe, expect, it } from 'vitest';
import { assetLedgerFileName } from './assets-file-name';
import { sanitizeFileName } from './file-name';

describe('assetLedgerFileName', () => {
  it('joins the department, the team and the fixed suffix', () => {
    expect(assetLedgerFileName({ department: '텝섹', name: '제1 보안연구소' })).toBe(
      '텝섹_제1 보안연구소_자산 취합 관리대장.xlsx',
    );
  });

  it('leaves the department out when it is empty, blank or missing', () => {
    const expected = '디자인팀_자산 취합 관리대장.xlsx';
    expect(assetLedgerFileName({ department: '', name: '디자인팀' })).toBe(expected);
    expect(assetLedgerFileName({ department: '   ', name: '디자인팀' })).toBe(expected);
    expect(assetLedgerFileName({ department: null, name: '디자인팀' })).toBe(expected);
    expect(assetLedgerFileName({ name: '디자인팀' })).toBe(expected);
  });

  it('replaces characters a file name cannot hold', () => {
    expect(assetLedgerFileName({ department: 'R&D/보안', name: '플랫폼:1팀' })).toBe(
      'R&D_보안_플랫폼_1팀_자산 취합 관리대장.xlsx',
    );
  });

  it('falls back to a generic team name when nothing usable is left', () => {
    expect(assetLedgerFileName(null)).toBe('팀_자산 취합 관리대장.xlsx');
    expect(assetLedgerFileName(undefined)).toBe('팀_자산 취합 관리대장.xlsx');
    expect(assetLedgerFileName({ department: '///', name: '???' })).toBe('팀_자산 취합 관리대장.xlsx');
  });

  it('survives the save-dialog sanitizer unchanged', () => {
    const name = assetLedgerFileName({ department: '텝섹', name: '제1 보안연구소' });
    expect(sanitizeFileName(name, 'fallback.xlsx')).toBe(name);
  });
});
