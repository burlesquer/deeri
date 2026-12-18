import {
  assetConfirmSchema,
  assetItemSchema,
  assetMemberSchema,
  assetOptionsSchema,
  collectionRequestSchema,
  welfareSlackTokenSchema,
} from '@deeri/shared';
import { NEEDS_TEAM_FOR_ASSETS_NOTICE } from '../../common/assets-access';
import { assetLedgerFileName } from '../../common/assets-file-name';
import {
  assetItemUpdateSchema,
  assetRefSchema,
  assetSignatureInputSchema,
  type AssetLedgerSaveResult,
} from '../../common/assets-payloads';
import { collectionMemberRefSchema, collectionRefSchema } from '../../common/collection-payloads';
import { sanitizeFileName } from '../../common/file-name';
import { ASSET_COLLECTION_CHANNELS, IPC } from '../../common/ipc';
import { noPayloadSchema } from '../../common/payloads';
import { fail, ok, type ClientErrorCode, type Result } from '../../common/result';
import { COLLECTION_STALE_CODES, registerCollectionIpc } from './collections';
import { refreshMe, type IpcContext } from './context';
import type { IpcRouter } from './router';
import { SAVE_FAILED_MESSAGE, saveXlsx } from './save-xlsx';

/** 화면이 알고 있는 내 소속이나 역할이 서버와 어긋났다는 뜻의 오류. 이때는 /me를 다시 받는다. */
const STALE_ROLE_CODES: readonly ClientErrorCode[] = ['NOT_IN_TEAM', 'FORBIDDEN'];
/** 화면이 알던 취합 상태(확인할 것, 진행 중인 취합)가 서버와 어긋났다는 뜻의 오류. 이때는 요약을 다시 받게 한다. */
const OVERVIEW_STALE_CODES: readonly ClientErrorCode[] = [
  ...STALE_ROLE_CODES,
  'ASSET_SUBMIT_CLOSED',
  'ASSET_LEDGER_NOT_READY',
  ...COLLECTION_STALE_CODES,
];

/** 팀 자산. 서버에 그대로 전하고, 느낌표가 바뀌는 일이 생기면 두 창에 알린다. */
export function registerAssetsIpc(router: IpcRouter, ctx: IpcContext): void {
  const { endpoints, session, panel, assets } = ctx;

  /** 권한이나 취합 상태가 어긋났다는 오류면 내 정보와 팀 자산 요약을 새로 맞춘 뒤 결과를 그대로 돌려준다. */
  const call = async <T>(request: () => Promise<Result<T>>): Promise<Result<T>> => {
    const result = await session.guard(request);
    if (result.ok) return result;
    if (STALE_ROLE_CODES.includes(result.error.code)) await refreshMe(ctx);
    if (OVERVIEW_STALE_CODES.includes(result.error.code)) assets.changed();
    return result;
  };

  /** 성공하면 느낌표가 달라질 수 있는 요청: 펫 메뉴와 패널이 요약을 다시 받게 한다. */
  const callAndNotify = async <T>(request: () => Promise<Result<T>>): Promise<Result<T>> => {
    const result = await call(request);
    if (result.ok) assets.changed();
    return result;
  };

  // 펫 메뉴의 느낌표와 패널의 관문용. 팀이 없으면 서버에 묻지 않는다.
  router.handle(IPC.assetsOverview, noPayloadSchema, async () => {
    const user = session.getUser();
    if (user && !user.team) return fail('NOT_IN_TEAM', NEEDS_TEAM_FOR_ASSETS_NOTICE);
    const result = await session.guard(() => endpoints.assetOverview());
    if (!result.ok && STALE_ROLE_CODES.includes(result.error.code)) await refreshMe(ctx);
    return result;
  });

  router.handle(IPC.assetsOptionsGet, noPayloadSchema, () => call(() => endpoints.assetOptions()));
  router.handle(IPC.assetsOptionsSet, assetOptionsSchema, (input) => call(() => endpoints.assetSetOptions(input)));

  router.handle(IPC.assetsMine, noPayloadSchema, () => call(() => endpoints.assetMine()));
  // 추가·수정·삭제: 취합 중에 서명한 뒤라면 서명이 풀려 느낌표가 다시 붙는다.
  router.handle(IPC.assetsItemCreate, assetItemSchema, (input) =>
    callAndNotify(() => endpoints.assetCreateItem(input)),
  );
  router.handle(IPC.assetsItemUpdate, assetItemUpdateSchema, ({ id, item }) =>
    callAndNotify(() => endpoints.assetUpdateItem(id, item)),
  );
  router.handle(IPC.assetsItemDelete, assetRefSchema, ({ id }) => callAndNotify(() => endpoints.assetDeleteItem(id)));

  // 서명: 내 느낌표가 사라진다.
  router.handle(IPC.assetsConfirm, assetConfirmSchema, (input) => callAndNotify(() => endpoints.assetConfirm(input)));
  router.handle(IPC.assetsMyCollections, noPayloadSchema, () => call(() => endpoints.assetMyCollections()));
  router.handle(IPC.assetsMySheet, collectionRefSchema, (input) => call(() => endpoints.assetMySheet(input)));
  router.handle(IPC.assetsSignature, assetSignatureInputSchema, (input) => call(() => endpoints.assetSignature(input)));

  router.handle(IPC.assetsAdminTeam, noPayloadSchema, () => call(() => endpoints.assetTeam()));
  router.handle(IPC.assetsAdminMember, assetMemberSchema, (input) => call(() => endpoints.assetMember(input)));
  registerCollectionIpc(router, {
    channels: ASSET_COLLECTION_CHANNELS,
    endpoints: endpoints.assetCollections,
    requestSchema: collectionRequestSchema,
    call,
    callAndNotify,
    saving: {
      panel,
      title: () => '지난 자산 관리대장 저장',
      fallbackName: () => assetLedgerFileName(session.getUser()?.team),
      logTag: 'assets-past-ledger-save',
    },
  });
  router.handle(IPC.assetsAdminCollectionMember, collectionMemberRefSchema, (input) =>
    call(() => endpoints.assetCollectionMember(input)),
  );

  // 관리대장 엑셀: 서버에서 받아, 저장 창에서 고른 자리에 메인 프로세스가 쓴다. (복후비 장부와 같은 길)
  router.handle(IPC.assetsAdminLedgerDownload, noPayloadSchema, async (): Promise<Result<AssetLedgerSaveResult>> => {
    const ledger = await call(() => endpoints.assetLedger());
    if (!ledger.ok) return ledger;
    // 서버가 준 이름도 그대로 믿지 않는다.
    const fallback = assetLedgerFileName(session.getUser()?.team);
    const saved = await saveXlsx({
      panel,
      title: '자산 취합 관리대장 저장',
      fileName: sanitizeFileName(ledger.data.fileName, fallback),
      base64: ledger.data.base64,
      logTag: 'assets-ledger-save',
    });
    if (saved.kind === 'failed') return fail('INTERNAL', SAVE_FAILED_MESSAGE);
    return ok(saved.kind === 'saved' ? { saved: true, fileName: saved.fileName } : { saved: false, fileName: null });
  });

  // 슬랙 봇 토큰: 검증한 뒤 서버로 넘기기만 한다. 이 프로세스에 보관하지도, 기록하지도 않는다.
  router.handle(IPC.assetsAdminSlackGet, noPayloadSchema, () => call(() => endpoints.assetSlack()));
  router.handle(IPC.assetsAdminSlackSet, welfareSlackTokenSchema, (input) =>
    call(() => endpoints.assetSetSlackToken(input)),
  );
  router.handle(IPC.assetsAdminSlackClear, noPayloadSchema, () => call(() => endpoints.assetClearSlackToken()));

  router.on(IPC.assetsNotifyChanged, noPayloadSchema, () => assets.changed());
}
