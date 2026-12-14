import { describe, expect, it } from 'vitest';
import { hasSupportNews } from './support';

describe('hasSupportNews', () => {
  it('is true for an unread notice or an unread reply', () => {
    expect(hasSupportNews(null)).toBe(false);
    expect(hasSupportNews({ unreadNotices: 0, unreadReplies: 0 })).toBe(false);
    expect(hasSupportNews({ unreadNotices: 1, unreadReplies: 0 })).toBe(true);
    expect(hasSupportNews({ unreadNotices: 0, unreadReplies: 2 })).toBe(true);
  });
});
