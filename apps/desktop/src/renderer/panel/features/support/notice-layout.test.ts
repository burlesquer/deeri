import { OPERATOR_LIMITS } from '@deeri/shared';
import { describe, expect, it } from 'vitest';
import {
  charsPerLine,
  CONTENT_MAX_HEIGHT,
  ERROR_NOTICE_ALLOWANCE,
  POST_BODY_TEXT_WIDTH,
  TEXT_LINE_HEIGHT,
} from '../team-space/team-space-layout';
import {
  NOTICE_BODY_VIEW_LINES,
  noticeFormHeight,
  noticeTextareaRows,
  noticeTitleLines,
  noticeViewHeight,
} from './notice-layout';

const L = OPERATOR_LIMITS;

describe('notice limits', () => {
  it('shows the longest notice written without line breaks whole, with the widest characters', () => {
    expect(L.noticeBodyMax).toBe(500);
    expect(L.noticeBodyLinesMax).toBe(21);
    expect(Math.ceil(L.noticeBodyMax / charsPerLine(POST_BODY_TEXT_WIDTH))).toBeLessThanOrEqual(NOTICE_BODY_VIEW_LINES);
  });

  it('counts the title and the writing box in screen lines', () => {
    // 제목 40자는 19자씩 3줄
    expect(noticeTitleLines()).toBe(3);
    expect(noticeTextareaRows()).toBe(18);
  });
});

describe('notice screens fit the panel without scrolling', () => {
  it('shows a full content box to a reader', () => {
    expect(noticeViewHeight('reader')).toBeLessThanOrEqual(CONTENT_MAX_HEIGHT);
  });

  it('shows a full content box to the operator, with its actions under the tabs', () => {
    expect(noticeViewHeight('operator')).toBeGreaterThan(noticeViewHeight('reader'));
    expect(noticeViewHeight('operator')).toBeLessThanOrEqual(CONTENT_MAX_HEIGHT);
  });

  it('uses the room it has: one more line would not fit', () => {
    expect(noticeViewHeight('operator') + TEXT_LINE_HEIGHT).toBeGreaterThan(CONTENT_MAX_HEIGHT);
  });

  it('holds the writing form even when saving fails, with no room for one more row', () => {
    expect(noticeFormHeight() + ERROR_NOTICE_ALLOWANCE).toBeLessThanOrEqual(CONTENT_MAX_HEIGHT);
    expect(noticeFormHeight() + 18 + ERROR_NOTICE_ALLOWANCE).toBeGreaterThan(CONTENT_MAX_HEIGHT);
  });
});
