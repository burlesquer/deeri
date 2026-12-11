import {
  characterSchema,
  scheduleMonthSchema,
  type BoardPageDto,
  type BoardPostDto,
  type ScheduleEntryDto,
  type ScheduleMonthDto,
  type TeamSpaceOverviewDto,
} from '@deeri/shared';
import { z } from 'zod';

/** 팀 게시판·일정 응답 검증용 스키마. 모양은 @deeri/shared team-space.ts의 DTO 인터페이스와 같아야 한다. */
const count = z.number().int().nonnegative();
const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const timeSchema = z.string().regex(/^\d{2}:\d{2}$/);

export const teamSpaceOverviewDtoSchema: z.ZodType<TeamSpaceOverviewDto> = z.object({
  board: z.object({ unreadPosts: count, newCommentPosts: count }),
  schedule: z.object({ newEntries: count }),
});

const postSummarySchema = z.object({
  id: z.string(),
  title: z.string(),
  notice: z.boolean(),
  authorId: z.string(),
  authorNickname: z.string(),
  createdAt: z.string(),
  commentCount: count,
  unread: z.boolean(),
  newComments: z.boolean(),
});

export const boardPageDtoSchema: z.ZodType<BoardPageDto> = z.object({
  items: z.array(postSummarySchema),
  total: count,
  page: z.number().int().positive(),
  pageSize: z.number().int().positive(),
  pageCount: z.number().int().positive(),
  unreadPosts: count,
  newCommentPosts: count,
});

const commentSchema = z.object({
  id: z.string(),
  authorId: z.string(),
  authorNickname: z.string(),
  character: characterSchema,
  body: z.string(),
  createdAt: z.string(),
  mine: z.boolean(),
  canDelete: z.boolean(),
  isNew: z.boolean(),
});

export const boardPostDtoSchema: z.ZodType<BoardPostDto> = z.object({
  id: z.string(),
  title: z.string(),
  body: z.string(),
  notice: z.boolean(),
  authorId: z.string(),
  authorLabel: z.string(),
  createdAt: z.string(),
  updatedAt: z.string().nullable(),
  mine: z.boolean(),
  canEdit: z.boolean(),
  canDelete: z.boolean(),
  comments: z.array(commentSchema),
});

export const scheduleEntryDtoSchema: z.ZodType<ScheduleEntryDto> = z.object({
  id: z.string(),
  userId: z.string(),
  nickname: z.string(),
  name: z.string().nullable(),
  character: characterSchema,
  title: z.string(),
  startDate: dateSchema,
  endDate: dateSchema,
  allDay: z.boolean(),
  startTime: timeSchema.nullable(),
  endTime: timeSchema.nullable(),
  createdAt: z.string(),
  mine: z.boolean(),
});

export const scheduleMonthDtoSchema: z.ZodType<ScheduleMonthDto> = z.object({
  month: scheduleMonthSchema,
  entries: z.array(scheduleEntryDtoSchema),
  seenAt: z.string(),
});
