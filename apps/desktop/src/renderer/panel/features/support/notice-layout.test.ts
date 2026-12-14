import { OPERATOR_LIMITS } from '@deeri/shared';
import { describe, expect, it } from 'vitest';
import { CONTENT_MAX_HEIGHT, ERROR_NOTICE_ALLOWANCE } from '../team-space/team-space-layout';
import {
  noticeBodyWorstLines,
  noticeFormHeight,
  noticeTextareaRows,
  noticeTitleLines,
  noticeViewHeight,
} from './notice-layout';

const L = OPERATOR_LIMITS;

describe('notice limits', () => {
  it('lets a notice run to ten lines', () => {
    expect(L.noticeBodyLinesMax).toBe(10);
  });

  it('counts the longest notice in screen lines', () => {
    // 제목 40자는 19자씩 3줄
    expect(noticeTitleLines()).toBe(3);
    // 보기: 빈 줄 9개 + 191자 한 줄(25자씩 8줄) = 17
    expect(noticeBodyWorstLines()).toBe(17);
    // 쓰기(작은 글꼴): 빈 줄 9개 + 191자 한 줄(32자씩 6줄) = 15
    expect(noticeTextareaRows()).toBe(15);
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

  it('holds the writing form even when saving fails', () => {
    expect(noticeFormHeight() + ERROR_NOTICE_ALLOWANCE).toBeLessThanOrEqual(CONTENT_MAX_HEIGHT);
  });
});
