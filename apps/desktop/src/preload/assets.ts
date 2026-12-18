import type { AssetsApi } from '../common/assets-api';
import { ASSET_COLLECTION_CHANNELS, IPC, type IpcChannel } from '../common/ipc';
import { createCollectionAdminApi } from './collections';

export interface AssetsBridge {
  invoke: <T>(channel: IpcChannel, payload?: unknown) => Promise<T>;
  send: (channel: IpcChannel, payload?: unknown) => void;
  subscribe: <T>(channel: IpcChannel, listener: (value: T) => void) => () => void;
}

/** `window.deeri.assets`. preload/index.ts가 길어지지 않게 따로 둔다. 정해진 채널만 부른다. */
export function createAssetsApi({ invoke, send, subscribe }: AssetsBridge): AssetsApi {
  return {
    overview: () => invoke(IPC.assetsOverview),
    options: () => invoke(IPC.assetsOptionsGet),
    mine: () => invoke(IPC.assetsMine),
    createItem: (input) => invoke(IPC.assetsItemCreate, input),
    updateItem: (input) => invoke(IPC.assetsItemUpdate, input),
    removeItem: (input) => invoke(IPC.assetsItemDelete, input),
    confirm: (input) => invoke(IPC.assetsConfirm, input),
    myCollections: () => invoke(IPC.assetsMyCollections),
    mySheet: (input) => invoke(IPC.assetsMySheet, input),
    signature: (input) => invoke(IPC.assetsSignature, input),
    setOptions: (input) => invoke(IPC.assetsOptionsSet, input),
    team: () => invoke(IPC.assetsAdminTeam),
    member: (input) => invoke(IPC.assetsAdminMember, input),
    ...createCollectionAdminApi(invoke, ASSET_COLLECTION_CHANNELS),
    collectionMember: (input) => invoke(IPC.assetsAdminCollectionMember, input),
    downloadLedger: () => invoke(IPC.assetsAdminLedgerDownload),
    slack: () => invoke(IPC.assetsAdminSlackGet),
    setSlackToken: (input) => invoke(IPC.assetsAdminSlackSet, input),
    clearSlackToken: () => invoke(IPC.assetsAdminSlackClear),
    notifyChanged: () => send(IPC.assetsNotifyChanged),
    onChanged: (listener) => subscribe<undefined>(IPC.assetsChanged, () => listener()),
  };
}
