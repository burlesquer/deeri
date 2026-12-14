import type { FeedbackCreateRequest, FeedbackMessageRequest, NoticeRequest } from '@deeri/shared';
import type { ApiClient } from './client';
import { doneSchema } from './dto';
import {
  myFeedbackMessageDeleteDtoSchema,
  myFeedbackPageDtoSchema,
  myFeedbackThreadDtoSchema,
  noticeListDtoSchema,
  operatorFeedbackMessageDeleteDtoSchema,
  operatorFeedbackPageDtoSchema,
  operatorFeedbackThreadDtoSchema,
  operatorNoticeDtoSchema,
  operatorNoticePageDtoSchema,
  operatorStatusDtoSchema,
  operatorTeamMemberPageDtoSchema,
  operatorTeamPageDtoSchema,
  supportOverviewDtoSchema,
} from './operator-dto';

const noticePath = (id: string): string => `/operator/notices/${encodeURIComponent(id)}`;
const myFeedbackPath = (id: string): string => `/feedback/${encodeURIComponent(id)}`;
const feedbackPath = (id: string): string => `/operator/feedback/${encodeURIComponent(id)}`;
const pageQuery = (page: number): { query: { page: string } } => ({ query: { page: String(page) } });

/** 공지·의견·운영 화면 엔드포인트. 목록은 @deeri/shared operator.ts 맨 위의 문서 주석을 따른다. */
export function createOperatorEndpoints(client: ApiClient) {
  const done = { schema: doneSchema, auth: true } as const;
  const notice = { schema: operatorNoticeDtoSchema, auth: true } as const;
  const thread = { schema: operatorFeedbackThreadDtoSchema, auth: true } as const;
  const mine = { schema: myFeedbackThreadDtoSchema, auth: true } as const;

  return {
    notices: () => client.request({ method: 'GET', path: '/notices', schema: noticeListDtoSchema, auth: true }),
    noticeSeen: (id: string) => client.request({ method: 'POST', path: `/notices/${encodeURIComponent(id)}/seen`, ...done }),
    supportOverview: () =>
      client.request({ method: 'GET', path: '/support/overview', schema: supportOverviewDtoSchema, auth: true }),
    feedbackMine: (page: number) =>
      client.request({ method: 'GET', path: '/feedback', ...pageQuery(page), schema: myFeedbackPageDtoSchema, auth: true }),
    feedbackSend: (body: FeedbackCreateRequest) => client.request({ method: 'POST', path: '/feedback', body, ...mine }),
    feedbackThread: (id: string) => client.request({ method: 'GET', path: myFeedbackPath(id), ...mine }),
    feedbackAppend: (id: string, body: FeedbackMessageRequest) =>
      client.request({ method: 'POST', path: `${myFeedbackPath(id)}/messages`, body, ...mine }),
    feedbackDelete: (id: string) => client.request({ method: 'DELETE', path: myFeedbackPath(id), ...done }),
    feedbackMessageDelete: (id: string, messageId: number) =>
      client.request({
        method: 'DELETE',
        path: `${myFeedbackPath(id)}/messages/${messageId}`,
        schema: myFeedbackMessageDeleteDtoSchema,
        auth: true,
      }),

    operatorNotices: (page: number) =>
      client.request({
        method: 'GET',
        path: '/operator/notices',
        ...pageQuery(page),
        schema: operatorNoticePageDtoSchema,
        auth: true,
      }),
    operatorCreateNotice: (body: NoticeRequest) =>
      client.request({ method: 'POST', path: '/operator/notices', body, ...notice }),
    operatorUpdateNotice: (id: string, body: NoticeRequest) =>
      client.request({ method: 'PUT', path: noticePath(id), body, ...notice }),
    operatorWithdrawNotice: (id: string) =>
      client.request({ method: 'POST', path: `${noticePath(id)}/withdraw`, ...notice }),
    operatorDeleteNotice: (id: string) => client.request({ method: 'DELETE', path: noticePath(id), ...done }),
    operatorFeedback: (page: number) =>
      client.request({
        method: 'GET',
        path: '/operator/feedback',
        ...pageQuery(page),
        schema: operatorFeedbackPageDtoSchema,
        auth: true,
      }),
    operatorFeedbackThread: (id: string) => client.request({ method: 'GET', path: feedbackPath(id), ...thread }),
    operatorReplyFeedback: (id: string, body: FeedbackMessageRequest) =>
      client.request({ method: 'POST', path: `${feedbackPath(id)}/messages`, body, ...thread }),
    operatorDeleteFeedback: (id: string) => client.request({ method: 'DELETE', path: feedbackPath(id), ...done }),
    operatorDeleteFeedbackMessage: (id: string, messageId: number) =>
      client.request({
        method: 'DELETE',
        path: `${feedbackPath(id)}/messages/${messageId}`,
        schema: operatorFeedbackMessageDeleteDtoSchema,
        auth: true,
      }),
    operatorStatus: () =>
      client.request({ method: 'GET', path: '/operator/status', schema: operatorStatusDtoSchema, auth: true }),
    operatorTeams: (page: number) =>
      client.request({
        method: 'GET',
        path: '/operator/teams',
        ...pageQuery(page),
        schema: operatorTeamPageDtoSchema,
        auth: true,
      }),
    operatorTeamMembers: (id: string, page: number) =>
      client.request({
        method: 'GET',
        path: `/operator/teams/${encodeURIComponent(id)}/members`,
        ...pageQuery(page),
        schema: operatorTeamMemberPageDtoSchema,
        auth: true,
      }),
  };
}
