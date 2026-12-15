import { OPERATOR_LIMITS } from '@deeri/shared';
import { describe, expect, it } from 'vitest';
import { CONTENT_MAX_HEIGHT, ERROR_NOTICE_ALLOWANCE } from '../team-space/team-space-layout';
import {
  canDeleteNotice,
  cleanFeedbackText,
  clientsText,
  counterText,
  dotDate,
  feedbackEntryMeta,
  noticeEntryMeta,
  senderNote,
  senderShortName,
  shortDate,
  TALK_COMPOSER_ROWS,
  TALK_VIEW_MAX_HEIGHT,
  talkScrollEdges,
  talkStamp,
} from './support-format';

describe('dates', () => {
  it('shows Korean dates for ISO times and plain dates', () => {
    expect(dotDate('2026-12-14')).toBe('2026.12.14');
    // 15:30 UTC는 한국에서 다음 날이다.
    expect(dotDate('2026-12-13T15:30:00.000Z')).toBe('2026.12.14');
    expect(shortDate('2026-12-13T15:30:00.000Z')).toBe('12.14');
    expect(dotDate('nonsense')).toBe('-');
  });
});

describe('text input', () => {
  it('keeps feedback text inside the character and line limits while typing', () => {
    const L = OPERATOR_LIMITS;
    expect(cleanFeedbackText('a'.repeat(L.feedbackBodyMax + 10))).toHaveLength(L.feedbackBodyMax);
    const lines = Array.from({ length: L.feedbackBodyLinesMax + 2 }, (_, index) => String(index));
    expect(cleanFeedbackText(lines.join('\r\n')).split('\n')).toHaveLength(L.feedbackBodyLinesMax);
    expect(cleanFeedbackText('탭\t글')).toBe('탭 글');
    expect(counterText('가나다', 500)).toBe('3 / 500자');
  });
});

describe('feedback sender', () => {
  it('uses the real name in the list when there is one, otherwise the nickname', () => {
    expect(senderShortName({ nickname: '사슴', name: '홍길동' })).toBe('홍길동');
    expect(senderShortName({ nickname: '사슴', name: null })).toBe('사슴');
    expect(senderShortName({ nickname: '사슴', name: '  ' })).toBe('사슴');
  });

  it('puts the team before the OS, and leaves it out for someone without a team', () => {
    expect(senderNote({ team: { department: '개발본부', name: '플랫폼팀' } }, 'windows')).toBe('개발본부 · 플랫폼팀 · Windows');
    expect(senderNote({ team: { department: '', name: '플랫폼팀' } }, 'macos')).toBe('플랫폼팀 · macOS');
    expect(senderNote({ team: null }, 'other')).toBe('기타');
  });
});

describe('clientsText', () => {
  it('lists each device with its OS, and says when nothing was reported', () => {
    expect(clientsText([{ os: 'windows', version: '0.1.13' }, { os: 'macos', version: '0.1.12' }])).toBe('Windows 0.1.13 · macOS 0.1.12');
    expect(clientsText([{ os: 'other', version: '0.1.13' }])).toBe('기타 0.1.13');
    expect(clientsText([])).toBe('모름');
  });
});

describe('notice rules', () => {
  it('labels the entry rows of the app info tab', () => {
    expect(noticeEntryMeta(3, 2)).toEqual({ text: '새 공지 2개', fresh: true });
    expect(noticeEntryMeta(3, 0)).toEqual({ text: '3개', fresh: false });
    expect(noticeEntryMeta(0, 0)).toEqual({ text: '없음', fresh: false });
    expect(feedbackEntryMeta(1)).toEqual({ text: '새 답글 1개', fresh: true });
    expect(feedbackEntryMeta(0)).toBeNull();
  });

  it('lets only withdrawn notices be deleted', () => {
    expect([canDeleteNotice('active'), canDeleteNotice('withdrawn')]).toEqual([false, true]);
  });
});

describe('talkStamp', () => {
  const now = Date.parse('2026-12-15T03:00:00.000Z');

  it('shows the Korean date and time of a message, without the year while it is this year', () => {
    // 01:12 UTC는 한국에서 10:12다.
    expect(talkStamp('2026-12-14T01:12:00.000Z', now)).toBe('12.14 10:12');
    // 15:30 UTC는 한국에서 다음 날 00:30이다.
    expect(talkStamp('2026-12-13T15:30:00.000Z', now)).toBe('12.14 00:30');
  });

  it('adds the year to a message from another year', () => {
    expect(talkStamp('2025-12-31T14:59:00.000Z', now)).toBe('2025.12.31 23:59');
    // 한국에서는 이미 새해다.
    expect(talkStamp('2025-12-31T15:00:00.000Z', now)).toBe('01.01 00:00');
  });

  it('falls back to the date alone when there is no time to show', () => {
    expect(talkStamp('2026-12-14', now)).toBe('2026.12.14');
    expect(talkStamp('nonsense', now)).toBe('-');
  });
});

describe('talkScrollEdges', () => {
  // 글타래는 맨 아래에서 scrollTop이 0이고, 위로 올릴수록 음수로 커진다.
  const box = (scrollTop: number) => ({ scrollTop, scrollHeight: 900, clientHeight: 400 });

  it('says there is more above when the thread opens at its newest message', () => {
    expect(talkScrollEdges(box(0))).toEqual({ above: true, below: false });
  });

  it('says there is more on both sides in the middle, and only below at the very top', () => {
    expect(talkScrollEdges(box(-200))).toEqual({ above: true, below: true });
    expect(talkScrollEdges(box(-500))).toEqual({ above: false, below: true });
  });

  it('shows neither edge when everything fits, and ignores sub-pixel leftovers', () => {
    expect(talkScrollEdges({ scrollTop: 0, scrollHeight: 300, clientHeight: 300 })).toEqual({ above: false, below: false });
    expect(talkScrollEdges({ scrollTop: -0.5, scrollHeight: 300.6, clientHeight: 300 })).toEqual({ above: false, below: false });
  });
});

describe('thread height', () => {
  it('leaves the thread what remains of the panel under the tabs, the title row, the composer and an error', () => {
    // 704 - 탭 64 - 제목 줄 35 - 간격 16 - 입력칸 묶음 138 - 오류 상자 42
    expect(TALK_VIEW_MAX_HEIGHT).toBe(409);
    expect(TALK_VIEW_MAX_HEIGHT + ERROR_NOTICE_ALLOWANCE).toBeLessThan(CONTENT_MAX_HEIGHT);
  });

  it('shows four lines of the composer at a time', () => {
    expect(TALK_COMPOSER_ROWS).toBe(4);
  });
});
