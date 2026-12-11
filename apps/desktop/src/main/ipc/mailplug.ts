import {
  mailplugApplySchema,
  mailplugDocRefSchema,
  mailplugDocsQuerySchema,
  mailplugLineSchema,
  mailplugStatusQuerySchema,
} from '../../common/mailplug';
import { IPC } from '../../common/ipc';
import { noPayloadSchema } from '../../common/payloads';
import { fail, ok, type Result } from '../../common/result';
import type { IpcContext } from './context';
import type { IpcRouter } from './router';

const SESSION_REQUIRED_MESSAGE = '로그인이 필요합니다.';

/**
 * 메일플러그 연차. 로그인은 이 PC의 전용 브라우저 프로필에만 있고, 불러온 자료도 이 PC에만 둔다:
 * Deeri 서버로 보내지 않고, 비밀번호와 OTP는 Deeri를 거치지 않는다.
 */
export function registerMailplugIpc(router: IpcRouter, ctx: IpcContext): void {
  const { session, mailplug } = ctx;

  /** 로그인한 사용자의 것으로만 일한다. */
  const asUser = async <T>(run: (userId: string) => Promise<Result<T>>): Promise<Result<T>> => {
    const user = session.getUser();
    if (!user) return fail('UNAUTHORIZED', SESSION_REQUIRED_MESSAGE);
    const result = await run(user.id);
    // 기다리는 사이 로그아웃했거나 계정이 바뀌었으면 결과를 다음 사람에게 넘기지 않는다.
    return session.getUser()?.id === user.id ? result : fail('UNAUTHORIZED', SESSION_REQUIRED_MESSAGE);
  };

  router.handle(IPC.mailplugOverview, noPayloadSchema, () => asUser(async (id) => ok(await mailplug.overview(id))));
  router.handle(IPC.mailplugAccount, noPayloadSchema, () => asUser(async (id) => ok(await mailplug.account(id))));
  router.handle(IPC.mailplugLogin, noPayloadSchema, () => asUser((id) => mailplug.login(id)));
  router.handle(IPC.mailplugLoginCancel, noPayloadSchema, () => asUser(async (id) => ok(await mailplug.cancelLogin(id))));
  router.handle(IPC.mailplugLoginFinish, noPayloadSchema, () => asUser(async (id) => ok(await mailplug.finishLogin(id))));
  router.handle(IPC.mailplugUnlink, noPayloadSchema, () => asUser((id) => mailplug.unlink(id)));
  router.handle(IPC.mailplugStatus, mailplugStatusQuerySchema, (query) => asUser((id) => mailplug.status(id, query)));
  router.handle(IPC.mailplugDocs, mailplugDocsQuerySchema, (query) => asUser((id) => mailplug.docs(id, query)));
  router.handle(IPC.mailplugPeople, noPayloadSchema, () => asUser((id) => mailplug.people(id)));
  router.handle(IPC.mailplugLineGet, noPayloadSchema, () => asUser(async (id) => ok(await mailplug.line(id))));
  router.handle(IPC.mailplugLineSet, mailplugLineSchema, (line) => asUser((id) => mailplug.saveLine(id, line)));
  router.handle(IPC.mailplugApply, mailplugApplySchema, (input) => asUser((id) => mailplug.apply(id, input)));
  router.handle(IPC.mailplugWithdraw, mailplugDocRefSchema, ({ id: docId }) => asUser((id) => mailplug.withdraw(id, docId)));
}
