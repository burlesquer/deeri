import { shell } from 'electron';
import {
  ASANA_TOKEN_PAGE_URL,
  asanaBookingInputSchema,
  asanaBookingRefSchema,
  asanaBookingUpdateSchema,
  asanaDayQuerySchema,
  asanaRepeatBookingSchema,
  asanaRepeatCheckSchema,
  asanaVerifySchema,
} from '../../common/asana';
import { IPC } from '../../common/ipc';
import { noPayloadSchema } from '../../common/payloads';
import { fail, ok, type Result } from '../../common/result';
import { logError } from '../log';
import type { IpcContext } from './context';
import type { IpcRouter } from './router';

const SESSION_REQUIRED_MESSAGE = '로그인이 필요합니다.';

/**
 * 아사나 회의실 예약. 토큰은 이 프로세스의 보관함과 아사나 호출에만 쓴다:
 * Deeri 서버로 보내지 않고, 렌더러로 돌려주지 않고, 기록하지 않는다.
 */
export function registerAsanaIpc(router: IpcRouter, ctx: IpcContext): void {
  const { session, asana, asanaNews } = ctx;

  /** 로그인한 사용자의 것으로만 일한다. */
  const asUser = async <T>(run: (userId: string) => Promise<Result<T>>): Promise<Result<T>> => {
    const user = session.getUser();
    if (!user) return fail('UNAUTHORIZED', SESSION_REQUIRED_MESSAGE);
    const result = await run(user.id);
    // 기다리는 사이 로그아웃했거나 계정이 바뀌었으면 결과를 다음 사람에게 넘기지 않는다.
    return session.getUser()?.id === user.id ? result : fail('UNAUTHORIZED', SESSION_REQUIRED_MESSAGE);
  };

  router.handle(IPC.asanaOverview, noPayloadSchema, () => asUser(async (id) => ok(await asana.overview(id))));
  router.handle(IPC.asanaAccount, noPayloadSchema, () => asUser(async (id) => ok(await asana.account(id))));
  router.handle(IPC.asanaVerify, asanaVerifySchema, ({ token }) =>
    asUser(async (id) => {
      const result = await asana.verify(id, token);
      // 확인하는 사이 탈퇴했으면 방금 저장한 토큰을 남기지 않는다.
      if (session.getUser()?.id !== id) asana.forget(id);
      // 다른 아사나 계정일 수 있다: 읽어 둔 참석 회의를 버린다.
      asanaNews.forget(id);
      return result;
    }),
  );
  router.handle(IPC.asanaUnlink, noPayloadSchema, () =>
    asUser((id) => {
      asanaNews.forget(id);
      return asana.unlink(id);
    }),
  );
  router.handle(IPC.asanaDay, asanaDayQuerySchema, (query) => asUser((id) => asana.day(id, query)));
  router.handle(IPC.asanaMine, noPayloadSchema, () => asUser((id) => asana.mine(id)));
  router.handle(IPC.asanaNews, noPayloadSchema, () => asUser((id) => asanaNews.news(id)));
  router.handle(IPC.asanaSeen, asanaBookingRefSchema, ({ gid }) => asUser((id) => asanaNews.seen(id, gid)));
  router.handle(IPC.asanaPeople, noPayloadSchema, () => asUser((id) => asana.people(id)));
  router.handle(IPC.asanaCreate, asanaBookingInputSchema, (input) => asUser((id) => asana.create(id, input)));
  router.handle(IPC.asanaUpdate, asanaBookingUpdateSchema, (input) => asUser((id) => asana.update(id, input)));
  router.handle(IPC.asanaDelete, asanaBookingRefSchema, ({ gid }) => asUser((id) => asana.remove(id, gid)));
  router.handle(IPC.asanaRepeatCheck, asanaRepeatCheckSchema, (input) => asUser((id) => asana.repeatCheck(id, input)));
  router.handle(IPC.asanaCreateRepeat, asanaRepeatBookingSchema, (input) => asUser((id) => asana.createRepeat(id, input)));

  // 열 주소는 여기 적힌 하나뿐이다: 렌더러가 주소를 정하지 못한다.
  router.on(IPC.asanaOpenTokenPage, noPayloadSchema, () => {
    shell.openExternal(ASANA_TOKEN_PAGE_URL).catch((error: unknown) => logError(IPC.asanaOpenTokenPage, error));
  });
}
