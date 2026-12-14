import { describe, expect, it } from 'vitest';
import {
  manualDownloadUrl,
  MAX_NOTES_LENGTH,
  MAX_PAST_RELEASES,
  pastReleases,
  releaseDateLabel,
  releaseShortDate,
  releaseSummary,
  releaseNotesText,
  trayUpdateLabel,
  updateModeFor,
} from './app-update';

describe('releaseNotesText', () => {
  it('keeps plain text and trims it', () => {
    expect(releaseNotesText('  - 장부 다운로드 수정\n- 알림 추가\n')).toBe('- 장부 다운로드 수정\n- 알림 추가');
  });

  it('joins per-version notes', () => {
    expect(releaseNotesText([{ version: '0.2.0', note: '둘' }, { version: '0.1.1', note: '하나' }])).toBe('둘\n\n하나');
  });

  it('drops HTML tags so nothing but text reaches the screen', () => {
    expect(releaseNotesText('<p>수정 <b>하나</b></p><script>alert(1)</script>')).toBe('수정 하나alert(1)');
  });

  it.each([null, undefined, '', '   ', 5, [], [{ version: '1', note: null }]])('has no notes for %j', (raw) => {
    expect(releaseNotesText(raw)).toBeNull();
  });

  it('cuts very long notes', () => {
    const text = releaseNotesText('가'.repeat(MAX_NOTES_LENGTH + 50));
    expect(text).toHaveLength(MAX_NOTES_LENGTH + 1);
    expect(text?.endsWith('…')).toBe(true);
  });
});

describe('manualDownloadUrl', () => {
  const feed = 'https://releases.example.com/deeri/';

  it('points at the dmg next to the feed', () => {
    expect(manualDownloadUrl(feed, [{ url: 'Deeri-0.2.0-universal-mac.zip' }, { url: 'Deeri-0.2.0-universal.dmg' }])).toBe(
      'https://releases.example.com/deeri/Deeri-0.2.0-universal.dmg',
    );
  });

  it('has no link when there is no dmg', () => {
    expect(manualDownloadUrl(feed, [{ url: 'Deeri-Setup-0.2.0.exe' }])).toBeNull();
    expect(manualDownloadUrl(feed, [])).toBeNull();
  });

  it.each(['https://evil.example.com/Deeri.dmg', 'http://releases.example.com/deeri/Deeri.dmg', '//evil.example.com/x.dmg'])(
    'refuses a file outside the release site: %s',
    (url) => {
      expect(manualDownloadUrl(feed, [{ url }])).toBeNull();
    },
  );
});

describe('updateModeFor', () => {
  it('installs by itself on Windows and macOS and hands over the installer elsewhere', () => {
    expect(updateModeFor('win32')).toBe('auto');
    expect(updateModeFor('darwin')).toBe('auto');
    expect(updateModeFor('linux')).toBe('manual');
  });
});

describe('trayUpdateLabel', () => {
  it('names the new version when there is one', () => {
    expect(trayUpdateLabel({ phase: 'none', version: null })).toBe('업데이트 확인');
    expect(trayUpdateLabel({ phase: 'available', version: '0.2.0' })).toBe('새 버전 0.2.0 업데이트');
    expect(trayUpdateLabel({ phase: 'failed', version: '0.2.0' })).toBe('새 버전 0.2.0 업데이트');
    expect(trayUpdateLabel({ phase: 'downloading', version: '0.2.0' })).toBe('새 버전 0.2.0 받는 중');
  });
});

describe('pastReleases', () => {
  const entry = (version: string, notes = `- ${version} 변경`, date = '2026-12-14') => ({ version, date, notes });

  it('keeps the written order and leaves out the running version', () => {
    const list = pastReleases([entry('0.1.13'), entry('0.1.12'), entry('0.1.11')], '0.1.13');
    expect(list.map((release) => release.version)).toEqual(['0.1.12', '0.1.11']);
    expect(list[0]).toEqual({ version: '0.1.12', date: '2026-12-14', notes: '- 0.1.12 변경' });
  });

  it('drops malformed entries and repeated versions, and strips tags from notes', () => {
    const list = pastReleases(
      [
        entry('0.1.12', '<b>- 굵게</b>'),
        entry('0.1.12', '- 두 번째'),
        entry('not-a-version'),
        entry('0.1.10', '   '),
        entry('0.1.9', '- 날짜가 이상함', '12/14'),
        { version: '0.1.8' },
        null,
        'text',
      ],
      '0.1.13',
    );
    expect(list).toEqual([{ version: '0.1.12', date: '2026-12-14', notes: '- 굵게' }]);
  });

  it('is empty when the file is not a list', () => {
    expect(pastReleases({ version: '0.1.12' }, '0.1.13')).toEqual([]);
    expect(pastReleases(null, '0.1.13')).toEqual([]);
  });

  it('stops at the limit', () => {
    const many = Array.from({ length: MAX_PAST_RELEASES + 5 }, (_, index) => entry(`0.0.${index}`));
    expect(pastReleases(many, '9.9.9')).toHaveLength(MAX_PAST_RELEASES);
  });
});

describe('releaseDateLabel', () => {
  it('writes the date with dots', () => {
    expect(releaseDateLabel('2026-12-14')).toBe('2026.12.14');
  });
});

describe('releaseSummary', () => {
  it('takes the first item and counts the rest', () => {
    expect(releaseSummary('- 하나\n- 둘\n- 셋')).toBe('하나 외 2건');
  });

  it('shows a single item as it is, ignoring blank lines and bullets', () => {
    expect(releaseSummary('\n- 하나\n\n')).toBe('하나');
    expect(releaseSummary('그냥 글')).toBe('그냥 글');
    expect(releaseSummary('')).toBe('');
  });
});

describe('releaseShortDate', () => {
  it('keeps the month and day', () => {
    expect(releaseShortDate('2026-12-14')).toBe('12.14');
  });
});
