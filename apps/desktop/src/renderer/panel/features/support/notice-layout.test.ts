import { OPERATOR_LIMITS } from '@deeri/shared';
import { describe, expect, it } from 'vitest';
import {
  charsPerLine,
  CONTENT_MAX_HEIGHT,
  ERROR_NOTICE_ALLOWANCE,
  POST_BODY_TEXT_WIDTH,
  TEXT_LINE_HEIGHT,
  worstWrappedLines,
} from '../team-space/team-space-layout';
import {
  noticeBodyWorstLines,
  noticeFormHeight,
  noticeTextareaRows,
  noticeTitleLines,
  noticeViewHeight,
} from './notice-layout';

const L = OPERATOR_LIMITS;

describe('notice limits', () => {
  it('lets a notice fill every visible line with the widest characters', () => {
    expect(L.noticeBodyLinesMax).toBe(18);
    expect(L.noticeBodyMax).toBe(L.noticeBodyLinesMax * charsPerLine(POST_BODY_TEXT_WIDTH));
  });

  it('counts the longest notice in screen lines', () => {
    // 제목 40자는 19자씩 3줄
    expect(noticeTitleLines()).toBe(3);
    expect(noticeBodyWorstLines()).toBe(L.noticeBodyLinesMax);
    expect(noticeTextareaRows()).toBe(L.noticeBodyLinesMax);
  });

  it('still holds every notice written under the earlier limits (200 characters, 10 line breaks)', () => {
    expect(worstWrappedLines(200, 10, charsPerLine(POST_BODY_TEXT_WIDTH))).toBeLessThanOrEqual(L.noticeBodyLinesMax);
  });
});

describe('notice screens fit the panel without scrolling', () => {
  it('shows the longest notice to a reader', () => {
    expect(noticeViewHeight('reader')).toBeLessThanOrEqual(CONTENT_MAX_HEIGHT);
  });

  it('shows the longest notice to the operator, with its actions and hints under the tabs', () => {
    expect(noticeViewHeight('operator')).toBeGreaterThan(noticeViewHeight('reader'));
    expect(noticeViewHeight('operator')).toBeLessThanOrEqual(CONTENT_MAX_HEIGHT);
  });

  it('uses the room it has: one more line would not fit', () => {
    expect(noticeViewHeight('operator') + TEXT_LINE_HEIGHT).toBeGreaterThan(CONTENT_MAX_HEIGHT);
  });

  it('holds the writing form even when saving fails', () => {
    expect(noticeFormHeight() + ERROR_NOTICE_ALLOWANCE).toBeLessThanOrEqual(CONTENT_MAX_HEIGHT);
  });
});
