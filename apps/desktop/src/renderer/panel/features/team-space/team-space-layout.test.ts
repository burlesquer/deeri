import { TEAM_SPACE_LIMITS } from '@deeri/shared';
import { describe, expect, it } from 'vitest';
import {
  boardListHeight,
  charsPerLine,
  COMMENT_TEXT_WIDTH,
  COMMENTS_PAGE_SIZE,
  CONTENT_MAX_HEIGHT,
  DAY_ENTRIES_PAGE_SIZE,
  ERROR_NOTICE_ALLOWANCE,
  POST_BODY_FOLD_LINES,
  POST_BODY_TEXT_WIDTH,
  POST_TITLE_TEXT_WIDTH,
  postBodyWorstLines,
  postExpandedHeight,
  postFormHeight,
  postTextareaRows,
  postTitleLines,
  postViewHeight,
  SMALL_GLYPH,
  scheduleFormHeight,
  scheduleScreenHeight,
  TEXTAREA_TEXT_WIDTH,
  worstWrappedLines,
} from './team-space-layout';

const L = TEAM_SPACE_LIMITS;
/** 한 달은 많아야 6주에 걸친다. */
const MAX_WEEKS = 6;

describe('worstWrappedLines', () => {
  it('counts a single short line as one line', () => {
    expect(worstWrappedLines(10, 1, 25)).toBe(1);
  });

  it('wraps one long line every perLine characters', () => {
    expect(worstWrappedLines(50, 1, 25)).toBe(2);
    expect(worstWrappedLines(51, 1, 25)).toBe(3);
  });

  it('finds the worst case: empty lines first, then every remaining character on one line', () => {
    // 7줄: 빈 줄 6개(줄바꿈 6자) + 104자 한 줄(25자씩 5줄) = 11
    expect(worstWrappedLines(110, 7, 25)).toBe(11);
    // 줄 수가 적어도 글자가 많으면 그쪽이 길 수 있다.
    expect(worstWrappedLines(200, 2, 10)).toBe(21);
  });

  it('agrees with brute force over every way of splitting the characters into lines', () => {
    const brute = (chars: number, lines: number, perLine: number): number => {
      let best = 0;
      const walk = (left: number, linesLeft: number, total: number): void => {
        if (linesLeft === 0) {
          best = Math.max(best, total);
          return;
        }
        for (let used = 0; used <= left; used += 1) walk(left - used, linesLeft - 1, total + Math.max(1, Math.ceil(used / perLine)));
      };
      for (let count = 1; count <= lines; count += 1) walk(chars - (count - 1), count, 0);
      return best;
    };

    for (const [chars, lines, perLine] of [
      [12, 3, 5],
      [17, 4, 4],
      [9, 4, 3],
    ] as const) {
      expect(worstWrappedLines(chars, lines, perLine)).toBe(brute(chars, lines, perLine));
    }
  });
});

describe('post view budget', () => {
  it('uses the real text widths: 25 characters per body line, 17 per title line', () => {
    expect(POST_BODY_TEXT_WIDTH).toBe(376);
    expect(charsPerLine(POST_BODY_TEXT_WIDTH)).toBe(25);
    expect(charsPerLine(POST_TITLE_TEXT_WIDTH)).toBe(17);
    expect(postTitleLines()).toBe(2);
  });

  it('fits a folded post, a full page of comments, the actions and an error inside the window cap', () => {
    const worst = postViewHeight(POST_BODY_FOLD_LINES, COMMENTS_PAGE_SIZE, true);

    expect(worst + ERROR_NOTICE_ALLOWANCE).toBeLessThanOrEqual(CONTENT_MAX_HEIGHT);
  });

  it('uses the room it has: one more comment per page would not fit', () => {
    expect(postViewHeight(POST_BODY_FOLD_LINES, COMMENTS_PAGE_SIZE + 1, true) + ERROR_NOTICE_ALLOWANCE).toBeGreaterThan(
      CONTENT_MAX_HEIGHT,
    );
  });

  it('fits the longest possible post once it is unfolded and the comments are put away', () => {
    expect(postBodyWorstLines()).toBe(21);
    // 줄바꿈 없이 쓴 500자는 25자씩 20줄
    expect(Math.ceil(L.postBodyMax / charsPerLine(POST_BODY_TEXT_WIDTH))).toBeLessThanOrEqual(postBodyWorstLines());
    expect(postExpandedHeight(postBodyWorstLines()) + ERROR_NOTICE_ALLOWANCE).toBeLessThanOrEqual(CONTENT_MAX_HEIGHT);
  });

  it('would not fit with the earlier limits (200 characters, 8 lines)', () => {
    const old = worstWrappedLines(200, 8, charsPerLine(POST_BODY_TEXT_WIDTH));

    expect(postViewHeight(old, COMMENTS_PAGE_SIZE, true) + ERROR_NOTICE_ALLOWANCE).toBeGreaterThan(CONTENT_MAX_HEIGHT);
  });
});

describe('post form budget', () => {
  it('wraps no later than the post view', () => {
    expect(TEXTAREA_TEXT_WIDTH).toBeLessThanOrEqual(POST_BODY_TEXT_WIDTH);
  });

  it('shows every post written under the earlier limits (110 characters, 11 lines) without unfolding', () => {
    expect(worstWrappedLines(110, 7, charsPerLine(TEXTAREA_TEXT_WIDTH))).toBeLessThanOrEqual(POST_BODY_FOLD_LINES);
  });

  it('fits the whole form and an error inside the window cap, with no room for one more row', () => {
    expect(postFormHeight(postTextareaRows()) + ERROR_NOTICE_ALLOWANCE).toBeLessThanOrEqual(CONTENT_MAX_HEIGHT);
    expect(postFormHeight(postTextareaRows() + 1) + ERROR_NOTICE_ALLOWANCE).toBeGreaterThan(CONTENT_MAX_HEIGHT);
  });
});

describe('board list budget', () => {
  it('fits a full page of posts, the write button and an error', () => {
    expect(boardListHeight(L.postsPageSize) + ERROR_NOTICE_ALLOWANCE).toBeLessThanOrEqual(CONTENT_MAX_HEIGHT);
  });
});

describe('schedule budget', () => {
  it('fits a six-week month, a full page of day entries, the add button and an error', () => {
    expect(scheduleScreenHeight(MAX_WEEKS, DAY_ENTRIES_PAGE_SIZE) + ERROR_NOTICE_ALLOWANCE).toBeLessThanOrEqual(
      CONTENT_MAX_HEIGHT,
    );
  });

  it('uses the room it has: one more entry per page would not fit', () => {
    expect(scheduleScreenHeight(MAX_WEEKS, DAY_ENTRIES_PAGE_SIZE + 1) + ERROR_NOTICE_ALLOWANCE).toBeGreaterThan(
      CONTENT_MAX_HEIGHT,
    );
  });

  it('fits the entry form with its time fields and an error', () => {
    expect(scheduleFormHeight() + ERROR_NOTICE_ALLOWANCE).toBeLessThanOrEqual(CONTENT_MAX_HEIGHT);
  });
});

describe('one-line fields', () => {
  it('fits the longest comment on one line next to the delete button', () => {
    expect(L.commentMax * SMALL_GLYPH).toBeLessThanOrEqual(COMMENT_TEXT_WIDTH);
  });
});
