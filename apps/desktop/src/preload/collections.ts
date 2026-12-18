import type { CollectionDetailDto } from '@deeri/shared';
import type { CollectionAdminApi } from '../common/collection-payloads';
import type { CollectionChannels, IpcChannel } from '../common/ipc';

type Invoke = <T>(channel: IpcChannel, payload?: unknown) => Promise<T>;

/** 취합을 다루는 요청: 세 기능이 채널 이름만 다르다. */
export const createCollectionAdminApi = <RequestInput, View, Detail extends CollectionDetailDto = CollectionDetailDto>(
  invoke: Invoke,
  channels: CollectionChannels,
): CollectionAdminApi<RequestInput, View, Detail> => ({
  collections: () => invoke(channels.list),
  requestCollection: (input) => invoke(channels.request, input),
  collection: (input) => invoke(channels.detail, input),
  changeCollectionDeadline: (input) => invoke(channels.deadline, input),
  recallCollection: (input) => invoke(channels.recall, input),
  downloadCollectionLedger: (input) => invoke(channels.ledger, input),
  autoCollection: () => invoke(channels.auto),
  saveAutoCollection: (input) => invoke(channels.autoSave, input),
});
