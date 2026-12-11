import { boardPostSchema, scheduleEntrySchema } from '@deeri/shared';
import { IPC } from '../../common/ipc';
import { noPayloadSchema } from '../../common/payloads';
import { fail, type ClientErrorCode, type Result } from '../../common/result';
import { NEEDS_TEAM_FOR_SPACE_NOTICE } from '../../common/team-space-access';
import {
  boardCommentCreateSchema,
  boardCommentRefSchema,
  boardPageInputSchema,
  boardPostRefSchema,
  boardPostUpdateSchema,
  scheduleMonthInputSchema,
  scheduleRefSchema,
  scheduleUpdateSchema,
} from '../../common/team-space-payloads';
import { refreshMe, type IpcContext } from './context';
import type { IpcRouter } from './router';

/** 화면이 알고 있는 내 소속이 서버와 어긋났다는 뜻의 오류. 이때는 /me를 다시 받는다. */
const STALE_TEAM_CODES: readonly ClientErrorCode[] = ['NOT_IN_TEAM'];

/** 팀 게시판과 팀 일정. 서버에 그대로 전하고, 느낌표가 바뀌는 일(글 열기, 일정 봄)이 생기면 두 창에 알린다. */
export function registerTeamSpaceIpc(router: IpcRouter, ctx: IpcContext): void {
  const { endpoints, session, teamSpace } = ctx;

  /** 팀이 없다는 오류면 내 정보를 새로 맞춘 뒤 결과를 그대로 돌려준다. */
  const call = async <T>(request: () => Promise<Result<T>>): Promise<Result<T>> => {
    const result = await session.guard(request);
    if (!result.ok && STALE_TEAM_CODES.includes(result.error.code)) await refreshMe(ctx);
    return result;
  };

  /** 성공하면 느낌표가 달라질 수 있는 요청: 펫 메뉴가 요약을 다시 받게 한다. */
  const callAndNotify = async <T>(request: () => Promise<Result<T>>): Promise<Result<T>> => {
    const result = await call(request);
    if (result.ok) teamSpace.changed();
    return result;
  };

  // 펫 메뉴의 느낌표용. 팀이 없으면 서버에 묻지 않는다.
  router.handle(IPC.teamSpaceOverview, noPayloadSchema, () => {
    const user = session.getUser();
    if (user && !user.team) return fail('NOT_IN_TEAM', NEEDS_TEAM_FOR_SPACE_NOTICE);
    return call(() => endpoints.teamSpaceOverview());
  });

  router.handle(IPC.teamSpacePosts, boardPageInputSchema, ({ page }) => call(() => endpoints.boardPosts(page)));
  // 글을 열면 읽은 것이 된다: 게시판 느낌표가 바뀐다.
  router.handle(IPC.teamSpacePost, boardPostRefSchema, ({ id }) => callAndNotify(() => endpoints.boardPost(id)));
  router.handle(IPC.teamSpacePostCreate, boardPostSchema, (input) => call(() => endpoints.boardCreatePost(input)));
  router.handle(IPC.teamSpacePostUpdate, boardPostUpdateSchema, ({ id, post }) =>
    call(() => endpoints.boardUpdatePost(id, post)),
  );
  // 안 읽은 글이나 새 댓글이 달린 내 글을 지우면 느낌표도 사라진다.
  router.handle(IPC.teamSpacePostDelete, boardPostRefSchema, ({ id }) =>
    callAndNotify(() => endpoints.boardDeletePost(id)),
  );
  // 댓글을 달면 서버가 그 글을 읽은 것으로 표시한다: 게시판 느낌표가 바뀔 수 있다.
  router.handle(IPC.teamSpaceCommentCreate, boardCommentCreateSchema, ({ postId, comment }) =>
    callAndNotify(() => endpoints.boardAddComment(postId, comment)),
  );
  router.handle(IPC.teamSpaceCommentDelete, boardCommentRefSchema, ({ postId, commentId }) =>
    call(() => endpoints.boardDeleteComment(postId, commentId)),
  );

  router.handle(IPC.teamSpaceScheduleMonth, scheduleMonthInputSchema, ({ month }) =>
    call(() => endpoints.scheduleMonth(month)),
  );
  router.handle(IPC.teamSpaceScheduleCreate, scheduleEntrySchema, (input) =>
    call(() => endpoints.scheduleCreate(input)),
  );
  router.handle(IPC.teamSpaceScheduleUpdate, scheduleUpdateSchema, ({ id, entry }) =>
    call(() => endpoints.scheduleUpdate(id, entry)),
  );
  router.handle(IPC.teamSpaceScheduleDelete, scheduleRefSchema, ({ id }) => call(() => endpoints.scheduleDelete(id)));
  // 일정 화면을 봤다: 일정 느낌표가 사라진다.
  router.handle(IPC.teamSpaceScheduleSeen, noPayloadSchema, () => callAndNotify(() => endpoints.scheduleSeen()));
}
