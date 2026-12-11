import { describe, expect, it } from 'vitest';
import {
  boardPageDtoSchema,
  boardPostDtoSchema,
  scheduleEntryDtoSchema,
  scheduleMonthDtoSchema,
  teamSpaceOverviewDtoSchema,
} from './team-space-dto';

const AT = '2026-12-09T05:20:00.000Z';
const CHARACTER = { body: 0, hat: 0, face: 0, neck: 0 };

const SUMMARY = {
  id: 'p1',
  title: '12월 팀 회식 장소 투표',
  notice: true,
  authorId: 'u1',
  authorNickname: '바기',
  createdAt: AT,
  commentCount: 5,
  unread: true,
  newComments: false,
};

const PAGE = {
  items: [SUMMARY],
  total: 23,
  page: 1,
  pageSize: 8,
  pageCount: 3,
  unreadPosts: 2,
  newCommentPosts: 1,
};

const COMMENT = {
  id: 'c1',
  authorId: 'u2',
  authorNickname: '혁이',
  character: CHARACTER,
  body: '저는 2번이요.',
  createdAt: AT,
  mine: false,
  canDelete: true,
  isNew: true,
};

const POST = {
  id: 'p1',
  title: '12월 팀 회식 장소 투표',
  body: '회식 장소를 정하려고 합니다.\n\n1. 고기집',
  notice: false,
  authorId: 'u1',
  authorLabel: '바기 (박기현)',
  createdAt: AT,
  updatedAt: null,
  mine: true,
  canEdit: true,
  canDelete: true,
  comments: [COMMENT],
};

const ENTRY = {
  id: 's1',
  userId: 'u1',
  nickname: '바기',
  name: '박기현',
  character: CHARACTER,
  title: '외근 · 판교 고객사',
  startDate: '2026-12-10',
  endDate: '2026-12-10',
  allDay: false,
  startTime: '14:00',
  endTime: '18:00',
  createdAt: AT,
  mine: true,
};

describe('team space response schemas', () => {
  it('accepts the overview and rejects negative counts', () => {
    const overview = { board: { unreadPosts: 2, newCommentPosts: 0 }, schedule: { newEntries: 1 } };

    expect(teamSpaceOverviewDtoSchema.safeParse(overview).success).toBe(true);
    expect(teamSpaceOverviewDtoSchema.safeParse({ ...overview, schedule: { newEntries: -1 } }).success).toBe(false);
    expect(teamSpaceOverviewDtoSchema.safeParse({ board: overview.board }).success).toBe(false);
  });

  it('accepts a board page and checks each row', () => {
    expect(boardPageDtoSchema.safeParse(PAGE).success).toBe(true);
    expect(boardPageDtoSchema.safeParse({ ...PAGE, items: [] }).success).toBe(true);
    expect(boardPageDtoSchema.safeParse({ ...PAGE, items: [{ ...SUMMARY, unread: undefined }] }).success).toBe(false);
    expect(boardPageDtoSchema.safeParse({ ...PAGE, page: 0 }).success).toBe(false);
    expect(boardPageDtoSchema.safeParse({ ...PAGE, unreadPosts: undefined }).success).toBe(false);
  });

  it('accepts a post with comments, an edited post and a post without comments', () => {
    expect(boardPostDtoSchema.safeParse(POST).success).toBe(true);
    expect(boardPostDtoSchema.safeParse({ ...POST, updatedAt: AT, comments: [] }).success).toBe(true);
  });

  it('rejects a post whose comment lacks its character or permissions', () => {
    expect(boardPostDtoSchema.safeParse({ ...POST, comments: [{ ...COMMENT, character: null }] }).success).toBe(false);
    expect(boardPostDtoSchema.safeParse({ ...POST, comments: [{ ...COMMENT, canDelete: undefined }] }).success).toBe(
      false,
    );
    expect(boardPostDtoSchema.safeParse({ ...POST, canEdit: undefined }).success).toBe(false);
  });

  it('accepts timed and all-day entries and rejects malformed dates and times', () => {
    const allDay = { ...ENTRY, id: 's2', name: null, allDay: true, startTime: null, endTime: null, mine: false };

    expect(scheduleEntryDtoSchema.safeParse(ENTRY).success).toBe(true);
    expect(scheduleEntryDtoSchema.safeParse(allDay).success).toBe(true);
    expect(scheduleEntryDtoSchema.safeParse({ ...ENTRY, startDate: '2026-12-1' }).success).toBe(false);
    expect(scheduleEntryDtoSchema.safeParse({ ...ENTRY, startTime: '2pm' }).success).toBe(false);
  });

  it('accepts a month of entries with the seen baseline', () => {
    const month = { month: '2026-12', entries: [ENTRY], seenAt: AT };

    expect(scheduleMonthDtoSchema.safeParse(month).success).toBe(true);
    expect(scheduleMonthDtoSchema.safeParse({ ...month, seenAt: undefined }).success).toBe(false);
    expect(scheduleMonthDtoSchema.safeParse({ ...month, month: '2026-13' }).success).toBe(false);
  });
});
