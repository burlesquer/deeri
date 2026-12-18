import { autoCollectionSchema, type CollectionDetailDto, type CollectionLedgerDto, type CollectionLedgerKind } from '@deeri/shared';
import type { z } from 'zod';
import {
  collectionDeadlineInputSchema,
  collectionLedgerInputSchema,
  collectionRefSchema,
  type CollectionLedgerInput,
  type CollectionLedgerSaveResult,
} from '../../common/collection-payloads';
import { sanitizeFileName } from '../../common/file-name';
import type { CollectionChannels } from '../../common/ipc';
import { noPayloadSchema } from '../../common/payloads';
import { fail, ok, type ClientErrorCode, type Result } from '../../common/result';
import type { CollectionEndpoints } from '../api/collection-endpoints';
import type { PanelWindow } from '../windows/panel';
import type { IpcRouter } from './router';
import { SAVE_FAILED_MESSAGE, saveXlsx } from './save-xlsx';

/** 화면이 알던 취합이 서버와 어긋났다는 뜻의 오류. 이때는 요약을 다시 받게 한다. */
export const COLLECTION_STALE_CODES: readonly ClientErrorCode[] = [
  'COLLECTION_ACTIVE',
  'COLLECTION_NOT_FOUND',
  'COLLECTION_CLOSED',
];

type Call = <T>(request: () => Promise<Result<T>>) => Promise<Result<T>>;

/** 지난 취합의 엑셀을 저장할 때 쓰는 것 */
export interface CollectionLedgerSaving {
  panel: PanelWindow;
  /** 저장 창의 제목 */
  title: (kind: CollectionLedgerKind) => string;
  /** 서버가 준 이름을 쓸 수 없을 때의 이름 */
  fallbackName: (kind: CollectionLedgerKind) => string;
  logTag: string;
}

export interface CollectionIpcOptions<S extends z.ZodTypeAny, View, Detail extends CollectionDetailDto> {
  channels: CollectionChannels;
  endpoints: CollectionEndpoints<z.infer<S>, View, Detail>;
  requestSchema: S;
  call: Call;
  /** 성공하면 두 창에 알리는 call. 관리자 자신도 대상일 수 있어, 바꾸는 요청은 내 느낌표도 바꾼다. */
  callAndNotify: Call;
  saving: CollectionLedgerSaving;
}

/** 취합 요청·목록·기한 변경·회수: 세 기능이 같다. 관리자인지는 서버가 확인한다. */
export function registerCollectionIpc<S extends z.ZodTypeAny, View, Detail extends CollectionDetailDto>(
  router: IpcRouter,
  { channels, endpoints, requestSchema, call, callAndNotify, saving }: CollectionIpcOptions<S, View, Detail>,
): void {
  router.handle(channels.list, noPayloadSchema, () => call(() => endpoints.list()));
  router.handle(channels.request, requestSchema, (input: z.infer<S>) => callAndNotify(() => endpoints.request(input)));
  router.handle(channels.detail, collectionRefSchema, (input) => call(() => endpoints.detail(input)));
  router.handle(channels.deadline, collectionDeadlineInputSchema, (input) =>
    callAndNotify(() => endpoints.changeDeadline(input)),
  );
  router.handle(channels.recall, collectionRefSchema, (input) => callAndNotify(() => endpoints.recall(input)));
  router.handle(channels.auto, noPayloadSchema, () => call(() => endpoints.auto()));
  router.handle(channels.autoSave, autoCollectionSchema, (input) => call(() => endpoints.saveAuto(input)));
  router.handle(channels.ledger, collectionLedgerInputSchema, (input) => saveLedger(() => call(() => endpoints.ledger(input)), input, saving));
}

/** 서버에서 받아, 저장 창에서 고른 자리에 메인 프로세스가 쓴다. 서버가 준 이름도 그대로 믿지 않는다. */
async function saveLedger(
  load: () => Promise<Result<CollectionLedgerDto>>,
  { kind }: CollectionLedgerInput,
  { panel, title, fallbackName, logTag }: CollectionLedgerSaving,
): Promise<Result<CollectionLedgerSaveResult>> {
  const ledger = await load();
  if (!ledger.ok) return ledger;
  const { fileName, base64 } = ledger.data;
  const saved = await saveXlsx({ panel, title: title(kind), fileName: sanitizeFileName(fileName, fallbackName(kind)), base64, logTag });
  if (saved.kind === 'failed') return fail('INTERNAL', SAVE_FAILED_MESSAGE);
  return ok(saved.kind === 'saved' ? { saved: true, fileName: saved.fileName } : { saved: false, fileName: null });
}
