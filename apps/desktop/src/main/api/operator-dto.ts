import {
  clientOsSchema,
  type MyFeedbackMessageDeleteDto,
  type MyFeedbackPageDto,
  type MyFeedbackThreadDto,
  type NoticeListDto,
  type OperatorFeedbackMessageDeleteDto,
  type OperatorFeedbackPageDto,
  type OperatorFeedbackThreadDto,
  type OperatorNoticeDto,
  type OperatorNoticePageDto,
  type OperatorStatusDto,
  type OperatorTeamMemberPageDto,
  type OperatorTeamPageDto,
  type SupportOverviewDto,
} from '@deeri/shared';
import { z } from 'zod';
import { teamMemberFields } from './dto';

/** 공지·의견·운영 화면 응답 검증용 스키마. 모양은 @deeri/shared operator.ts의 DTO 인터페이스와 같아야 한다. */
const count = z.number().int().nonnegative();
const positive = z.number().int().positive();
const page = { total: count, page: positive, pageSize: positive, pageCount: positive };

export const noticeListDtoSchema: z.ZodType<NoticeListDto> = z.object({
  items: z.array(z.object({ id: z.string(), title: z.string(), body: z.string(), publishedAt: z.string(), unread: z.boolean() })),
  unreadCount: count,
});

export const operatorNoticeDtoSchema: z.ZodType<OperatorNoticeDto> = z.object({
  id: z.string(),
  title: z.string(),
  body: z.string(),
  status: z.enum(['active', 'withdrawn']),
  createdAt: z.string(),
  updatedAt: z.string(),
  withdrawnAt: z.string().nullable(),
});

export const operatorNoticePageDtoSchema: z.ZodType<OperatorNoticePageDto> = z.object({
  items: z.array(operatorNoticeDtoSchema),
  ...page,
});

const messageSchema = z.object({
  id: positive,
  author: z.enum(['user', 'operator']),
  body: z.string(),
  createdAt: z.string(),
});

export const supportOverviewDtoSchema: z.ZodType<SupportOverviewDto> = z.object({
  unreadNotices: count,
  unreadReplies: count,
});

const myStatusSchema = z.enum(['received', 'seen', 'replied', 'new-reply']);

export const myFeedbackPageDtoSchema: z.ZodType<MyFeedbackPageDto> = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      preview: z.string(),
      os: clientOsSchema,
      createdAt: z.string(),
      status: myStatusSchema,
      messageCount: count,
    }),
  ),
  unreadCount: count,
  ...page,
});

export const myFeedbackThreadDtoSchema: z.ZodType<MyFeedbackThreadDto> = z.object({
  id: z.string(),
  os: clientOsSchema,
  createdAt: z.string(),
  status: myStatusSchema,
  messages: z.array(messageSchema.extend({ unread: z.boolean(), deletable: z.boolean() })),
});

export const myFeedbackMessageDeleteDtoSchema: z.ZodType<MyFeedbackMessageDeleteDto> = z.object({
  thread: myFeedbackThreadDtoSchema.nullable(),
});

const operatorStatusSchema = z.enum(['new', 'updated', 'replied', 'seen']);
const senderSchema = z.object({
  nickname: z.string(),
  name: z.string().nullable(),
  team: z.object({ department: z.string(), name: z.string() }).nullable(),
});

export const operatorFeedbackPageDtoSchema: z.ZodType<OperatorFeedbackPageDto> = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      sender: senderSchema,
      preview: z.string(),
      os: clientOsSchema,
      createdAt: z.string(),
      status: operatorStatusSchema,
      messageCount: count,
    }),
  ),
  newCount: count,
  ...page,
});

export const operatorFeedbackThreadDtoSchema: z.ZodType<OperatorFeedbackThreadDto> = z.object({
  id: z.string(),
  sender: senderSchema,
  os: clientOsSchema,
  createdAt: z.string(),
  status: operatorStatusSchema,
  messages: z.array(messageSchema.extend({ deletable: z.boolean() })),
});

export const operatorFeedbackMessageDeleteDtoSchema: z.ZodType<OperatorFeedbackMessageDeleteDto> = z.object({
  thread: operatorFeedbackThreadDtoSchema,
});

export const operatorStatusDtoSchema: z.ZodType<OperatorStatusDto> = z.object({
  teamCount: count,
  userCount: count,
  latestVersion: z.string().nullable(),
  latestVersionUsers: count,
});

export const operatorTeamPageDtoSchema: z.ZodType<OperatorTeamPageDto> = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      department: z.string(),
      name: z.string(),
      adminNickname: z.string(),
      memberCount: count,
    }),
  ),
  ...page,
});

export const operatorTeamMemberPageDtoSchema: z.ZodType<OperatorTeamMemberPageDto, z.ZodTypeDef, unknown> = z.object({
  team: z.object({ department: z.string(), name: z.string() }),
  items: z.array(
    z.object({
      ...teamMemberFields,
      clients: z.array(z.object({ os: clientOsSchema, version: z.string(), outdated: z.boolean() })),
      outdated: z.boolean(),
    }),
  ),
  ...page,
});
