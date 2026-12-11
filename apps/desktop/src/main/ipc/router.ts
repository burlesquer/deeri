import { ipcMain, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron';
import type { z } from 'zod';
import type { IpcChannel } from '../../common/ipc';
import { fail, networkFailure, type Result } from '../../common/result';
import { issueMessage } from '../../common/validation';
import { logError } from '../log';

const UNTRUSTED_SENDER_MESSAGE = '허용되지 않은 요청입니다.';

export interface IpcRouter {
  /** 결과 봉투를 돌려주는 요청-응답 채널 */
  handle<S extends z.ZodTypeAny, T>(
    channel: IpcChannel,
    schema: S,
    handler: (input: z.infer<S>) => Promise<Result<T>> | Result<T>,
  ): void;
  /** 봉투 없이 값만 돌려주는 조회 채널 */
  query<T>(channel: IpcChannel, handler: () => Promise<T> | T): void;
  /** 응답이 없는 단방향 채널. 검증에 실패한 메시지는 버린다. */
  on<S extends z.ZodTypeAny>(channel: IpcChannel, schema: S, listener: (input: z.infer<S>) => void): void;
}

/**
 * 모든 IPC 입력은 여기서 (1) 보낸 창이 우리 창인지, (2) 페이로드가 스키마에 맞는지 확인한 뒤에만 처리된다.
 */
export function createIpcRouter(isTrustedSender: (senderId: number) => boolean): IpcRouter {
  const trusted = (event: IpcMainEvent | IpcMainInvokeEvent): boolean =>
    isTrustedSender(event.sender.id);

  return {
    handle(channel, schema, handler) {
      ipcMain.handle(channel, async (event, raw: unknown) => {
        if (!trusted(event)) return fail('FORBIDDEN', UNTRUSTED_SENDER_MESSAGE);
        const parsed = schema.safeParse(raw);
        if (!parsed.success) return fail('VALIDATION', issueMessage(parsed.error.issues[0]));
        try {
          return await handler(parsed.data);
        } catch (error) {
          logError(channel, error);
          return networkFailure();
        }
      });
    },
    query(channel, handler) {
      ipcMain.handle(channel, async (event) => {
        if (!trusted(event)) throw new Error(UNTRUSTED_SENDER_MESSAGE);
        return handler();
      });
    },
    on(channel, schema, listener) {
      ipcMain.on(channel, (event, raw: unknown) => {
        if (!trusted(event)) return;
        const parsed = schema.safeParse(raw);
        if (!parsed.success) return;
        try {
          listener(parsed.data);
        } catch (error) {
          logError(channel, error);
        }
      });
    },
  };
}
