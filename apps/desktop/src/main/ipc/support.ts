import { noticeSchema } from '@deeri/shared';
import { IPC } from '../../common/ipc';
import { noPayloadSchema } from '../../common/payloads';
import type { Result } from '../../common/result';
import {
  feedbackMessageRefInputSchema,
  feedbackSendInputSchema,
  feedbackWriteInputSchema,
  noticeUpdateInputSchema,
  pageInputSchema,
  refInputSchema,
  teamMembersInputSchema,
} from '../../common/support-payloads';
import { refreshMe, type IpcContext } from './context';
import type { IpcRouter } from './router';

/**
 * 공지, 내 의견, 운영 화면. 서버에 그대로 전한다. 의견에 함께 가는 운영체제는 화면이 아니라 여기서 붙인다.
 * 느낌표가 바뀌는 일(공지를 봄, 답글을 읽음, 의견을 지움)이 생기면 두 창에 알린다(support:changed).
 */
export function registerSupportIpc(router: IpcRouter, ctx: IpcContext): void {
  const { endpoints, session, support } = ctx;
  const { os, changed } = support;

  const call = <T>(request: () => Promise<Result<T>>): Promise<Result<T>> => session.guard(request);
  const notify = async <T>(request: Promise<Result<T>>): Promise<Result<T>> => {
    const result = await request;
    if (result.ok) changed();
    return result;
  };

  router.handle(IPC.supportOverview, noPayloadSchema, () => call(() => endpoints.supportOverview()));
  router.handle(IPC.supportNotices, noPayloadSchema, () => call(() => endpoints.notices()));
  // 공지를 눌러 열면 그 공지는 읽은 것이 된다: 느낌표가 바뀐다.
  router.handle(IPC.supportNoticeSeen, refInputSchema, ({ id }) => notify(call(() => endpoints.noticeSeen(id))));
  router.handle(IPC.supportFeedbackList, pageInputSchema, ({ page }) => call(() => endpoints.feedbackMine(page)));
  // 타래를 열면 그 답글들은 읽은 것이 된다: 느낌표가 바뀐다.
  router.handle(IPC.supportFeedbackThread, refInputSchema, ({ id }) => notify(call(() => endpoints.feedbackThread(id))));
  router.handle(IPC.supportFeedbackSend, feedbackSendInputSchema, ({ body }) =>
    call(() => endpoints.feedbackSend({ body, os })),
  );
  router.handle(IPC.supportFeedbackAppend, feedbackWriteInputSchema, ({ id, body }) =>
    call(() => endpoints.feedbackAppend(id, { body })),
  );
  router.handle(IPC.supportFeedbackDelete, refInputSchema, ({ id }) => notify(call(() => endpoints.feedbackDelete(id))));
  // 마지막 글을 지우면 의견도 사라진다: 느낌표가 바뀔 수 있다.
  router.handle(IPC.supportFeedbackMessageDelete, feedbackMessageRefInputSchema, ({ id, messageId }) =>
    notify(call(() => endpoints.feedbackMessageDelete(id, messageId))),
  );

  // ---------- 운영 화면 ----------

  /** 운영자가 아니라는 답이면(설정이 바뀌었다) 내 정보를 새로 맞춘다: 메뉴에서 운영 칩이 사라진다. */
  const operator = async <T>(request: () => Promise<Result<T>>): Promise<Result<T>> => {
    const result = await session.guard(request);
    if (!result.ok && result.error.code === 'FORBIDDEN') await refreshMe(ctx);
    return result;
  };

  router.handle(IPC.operatorNotices, pageInputSchema, ({ page }) => operator(() => endpoints.operatorNotices(page)));
  // 공지를 올리거나 내리거나 지우면 내 느낌표도 달라질 수 있다.
  router.handle(IPC.operatorNoticeCreate, noticeSchema, (input) =>
    notify(operator(() => endpoints.operatorCreateNotice(input))),
  );
  router.handle(IPC.operatorNoticeUpdate, noticeUpdateInputSchema, ({ id, notice }) =>
    notify(operator(() => endpoints.operatorUpdateNotice(id, notice))),
  );
  router.handle(IPC.operatorNoticeWithdraw, refInputSchema, ({ id }) =>
    notify(operator(() => endpoints.operatorWithdrawNotice(id))),
  );
  router.handle(IPC.operatorNoticeDelete, refInputSchema, ({ id }) =>
    notify(operator(() => endpoints.operatorDeleteNotice(id))),
  );
  router.handle(IPC.operatorFeedback, pageInputSchema, ({ page }) => operator(() => endpoints.operatorFeedback(page)));
  router.handle(IPC.operatorFeedbackThread, refInputSchema, ({ id }) =>
    operator(() => endpoints.operatorFeedbackThread(id)),
  );
  router.handle(IPC.operatorFeedbackReply, feedbackWriteInputSchema, ({ id, body }) =>
    operator(() => endpoints.operatorReplyFeedback(id, { body })),
  );
  router.handle(IPC.operatorFeedbackDelete, refInputSchema, ({ id }) =>
    operator(() => endpoints.operatorDeleteFeedback(id)),
  );
  router.handle(IPC.operatorFeedbackMessageDelete, feedbackMessageRefInputSchema, ({ id, messageId }) =>
    operator(() => endpoints.operatorDeleteFeedbackMessage(id, messageId)),
  );
  router.handle(IPC.operatorStatus, noPayloadSchema, () => operator(() => endpoints.operatorStatus()));
  router.handle(IPC.operatorTeams, pageInputSchema, ({ page }) => operator(() => endpoints.operatorTeams(page)));
  router.handle(IPC.operatorTeamMembers, teamMembersInputSchema, ({ id, page }) =>
    operator(() => endpoints.operatorTeamMembers(id, page)),
  );
}
