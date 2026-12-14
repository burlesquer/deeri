import { describe, expect, it } from 'vitest';
import { historyProblem, recordRelease, todayInSeoul } from './release-history.mjs';

describe('recordRelease', () => {
  const old = [{ version: '0.1.12', date: '2026-12-14', notes: '- 달력' }];

  it('puts the new version on top without touching the given list', () => {
    const next = recordRelease(old, { version: '0.1.13', date: '2026-12-20', notes: '- 이력' });
    expect(next.map((item) => item.version)).toEqual(['0.1.13', '0.1.12']);
    expect(old).toHaveLength(1);
  });

  it('rewrites the same version in place of the old entry and keeps its first date', () => {
    const next = recordRelease(old, { version: '0.1.12', date: '2026-12-25', notes: '- 고친 글' });
    expect(next).toEqual([{ version: '0.1.12', date: '2026-12-14', notes: '- 고친 글' }]);
  });

  it('starts from nothing when the history is not a list', () => {
    expect(recordRelease(null, { version: '0.1.13', date: '2026-12-20', notes: '- 이력' })).toHaveLength(1);
  });
});

describe('historyProblem', () => {
  it('ignores line-ending differences (a Windows checkout reads the notes with \\r\\n)', () => {
    const history = [{ version: '0.1.13', date: '2026-12-14', notes: '- 하나\n- 둘' }];
    expect(historyProblem(history, '0.1.13', '- 하나\r\n- 둘\r\n')).toBeNull();
  });

  const history = [{ version: '0.1.13', date: '2026-12-20', notes: '- 이력\n' }];

  it('is null when the top entry is this version with these notes', () => {
    expect(historyProblem(history, '0.1.13', '- 이력')).toBeNull();
  });

  it('says what is wrong otherwise', () => {
    expect(historyProblem(history, '0.1.14', '- 이력')).toContain('0.1.14');
    expect(historyProblem(history, '0.1.13', '- 다른 글')).toContain('release-notes.md');
    expect(historyProblem([], '0.1.13', '- 이력')).toContain('0.1.13');
  });
});

describe('todayInSeoul', () => {
  it('uses the Seoul date, not UTC', () => {
    expect(todayInSeoul(new Date('2026-12-13T16:30:00Z'))).toBe('2026-12-14');
  });
});
