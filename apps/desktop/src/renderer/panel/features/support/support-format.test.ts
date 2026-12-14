import { OPERATOR_LIMITS } from '@deeri/shared';
import { describe, expect, it } from 'vitest';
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
  TALK_PAGE_BUDGET,
  talkMessageHeight,
  talkPages,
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

describe('talkPages', () => {
  const message = (body: string) => ({ body });

  it('keeps short messages together and in order', () => {
    const messages = ['하나', '둘', '셋'].map(message);
    expect(talkPages(messages)).toEqual([messages]);
    expect(talkPages([])).toEqual([]);
  });

  it('starts a new page when the next message would not fit, and never drops or reorders one', () => {
    const messages = Array.from({ length: OPERATOR_LIMITS.feedbackMessagesMax }, (_, index) => message(`${index} ${'가'.repeat(120)}`));
    const pages = talkPages(messages);

    expect(pages.flat()).toEqual(messages);
    expect(pages.length).toBeGreaterThan(1);
    for (const page of pages) {
      const height = page.reduce((sum, item) => sum + talkMessageHeight(item.body), 0);
      expect(page.length === 1 || height <= TALK_PAGE_BUDGET).toBe(true);
    }
  });

  it('gives the longest possible message a page of its own', () => {
    const long = message('가'.repeat(OPERATOR_LIMITS.feedbackBodyMax));
    expect(talkPages([message('짧은 글'), long, message('짧은 글')]).map((page) => page.length)).toEqual([1, 1, 1]);
  });
});
