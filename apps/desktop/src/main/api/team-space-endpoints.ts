import type { BoardCommentRequest, BoardPostRequest, ScheduleEntryRequest } from '@deeri/shared';
import type { ApiClient } from './client';
import { doneSchema } from './dto';
import {
  boardPageDtoSchema,
  boardPostDtoSchema,
  scheduleEntryDtoSchema,
  scheduleMonthDtoSchema,
  teamSpaceOverviewDtoSchema,
} from './team-space-dto';

const postPath = (id: string): string => `/board/posts/${encodeURIComponent(id)}`;
const commentPath = (postId: string, commentId: string): string =>
  `${postPath(postId)}/comments/${encodeURIComponent(commentId)}`;
const schedulePath = (id: string): string => `/schedule/${encodeURIComponent(id)}`;

/** 팀 게시판·일정 엔드포인트. 목록은 @deeri/shared team-space.ts 맨 위의 문서 주석을 따른다. */
export function createTeamSpaceEndpoints(client: ApiClient) {
  const post = { schema: boardPostDtoSchema, auth: true } as const;
  const entry = { schema: scheduleEntryDtoSchema, auth: true } as const;
  const done = { schema: doneSchema, auth: true } as const;

  return {
    teamSpaceOverview: () =>
      client.request({ method: 'GET', path: '/team-space/overview', schema: teamSpaceOverviewDtoSchema, auth: true }),
    boardPosts: (page: number) =>
      client.request({
        method: 'GET',
        path: '/board/posts',
        query: { page: String(page) },
        schema: boardPageDtoSchema,
        auth: true,
      }),
    boardPost: (id: string) => client.request({ method: 'GET', path: postPath(id), ...post }),
    boardCreatePost: (body: BoardPostRequest) => client.request({ method: 'POST', path: '/board/posts', body, ...post }),
    boardUpdatePost: (id: string, body: BoardPostRequest) =>
      client.request({ method: 'PUT', path: postPath(id), body, ...post }),
    boardDeletePost: (id: string) => client.request({ method: 'DELETE', path: postPath(id), ...done }),
    boardAddComment: (postId: string, body: BoardCommentRequest) =>
      client.request({ method: 'POST', path: `${postPath(postId)}/comments`, body, ...post }),
    boardDeleteComment: (postId: string, commentId: string) =>
      client.request({ method: 'DELETE', path: commentPath(postId, commentId), ...post }),
    scheduleMonth: (month: string) =>
      client.request({ method: 'GET', path: '/schedule', query: { month }, schema: scheduleMonthDtoSchema, auth: true }),
    scheduleCreate: (body: ScheduleEntryRequest) => client.request({ method: 'POST', path: '/schedule', body, ...entry }),
    scheduleUpdate: (id: string, body: ScheduleEntryRequest) =>
      client.request({ method: 'PUT', path: schedulePath(id), body, ...entry }),
    scheduleDelete: (id: string) => client.request({ method: 'DELETE', path: schedulePath(id), ...done }),
    scheduleSeen: () => client.request({ method: 'POST', path: '/schedule/seen', ...done }),
  };
}
