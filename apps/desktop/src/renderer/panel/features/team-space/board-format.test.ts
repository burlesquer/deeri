import { describe, expect, it } from 'vitest';
import { boardListTitle, commentTime, postDateTime, postDay } from './board-format';

describe('boardListTitle', () => {
  it('lists the total, unread posts and my posts with new comments', () => {
    expect(boardListTitle({ total: 23, unreadPosts: 2, newCommentPosts: 1 })).toBe(
      '글 23개 · 안 읽은 글 2개 · 내 글 새 댓글 1개',
    );
  });

  it('leaves out the parts that are zero, but always shows the total', () => {
    expect(boardListTitle({ total: 23, unreadPosts: 0, newCommentPosts: 1 })).toBe('글 23개 · 내 글 새 댓글 1개');
    expect(boardListTitle({ total: 5, unreadPosts: 2, newCommentPosts: 0 })).toBe('글 5개 · 안 읽은 글 2개');
    expect(boardListTitle({ total: 0, unreadPosts: 0, newCommentPosts: 0 })).toBe('글 0개');
  });
});

describe('dates in Korean time', () => {
  // 2026-12-09 14:20 KST
  const AT = '2026-12-09T05:20:00.000Z';

  it('shows the list date as MM.DD', () => {
    expect(postDay(AT)).toBe('12.09');
    // UTC로는 전날이지만 한국 시간으로는 다음 날이다.
    expect(postDay('2026-12-09T16:00:00.000Z')).toBe('12.10');
  });

  it('shows the post time as 12월 9일 14:20', () => {
    expect(postDateTime(AT)).toBe('12월 9일 14:20');
  });

  it('shows the comment time as 12.09 14:20', () => {
    expect(commentTime(AT)).toBe('12.09 14:20');
  });

  it('shows a dash for a broken time', () => {
    expect(postDay('nope')).toBe('-');
    expect(postDateTime('nope')).toBe('-');
    expect(commentTime('nope')).toBe('-');
  });
});
