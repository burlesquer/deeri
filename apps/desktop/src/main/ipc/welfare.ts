import {
  welfareAlarmsSchema,
  welfareCollectionRequestSchema,
  welfareCreditSchema,
  welfareMonthQuerySchema,
  welfareSlackTokenSchema,
  welfareTransactionsQuerySchema,
  welfareVerifySchema,
} from '@deeri/shared';
import { collectionMemberRefSchema } from '../../common/collection-payloads';
import { ledgerFileName, sanitizeFileName } from '../../common/file-name';
import { IPC, WELFARE_COLLECTION_CHANNELS } from '../../common/ipc';
import {
  noPayloadSchema,
  welfarePrevBalanceInputSchema,
  welfareSignInputSchema,
  type LedgerSaveResult,
} from '../../common/payloads';
import { fail, ok, type ClientErrorCode, type Result } from '../../common/result';
import { NEEDS_TEAM_NOTICE } from '../../common/welfare-access';
import type { WelfareAccountView } from '../../common/welfare-account';
import { VERIFY_IN_PROGRESS_MESSAGE } from '../welfare/verify-service';
import { COLLECTION_STALE_CODES, registerCollectionIpc } from './collections';
import { refreshMe, type IpcContext } from './context';
import type { IpcRouter } from './router';
import { SAVE_FAILED_MESSAGE, saveXlsx } from './save-xlsx';

/** 화면이 알고 있는 내 소속이나 역할이 서버와 어긋났다는 뜻의 오류. 이때는 /me를 다시 받는다. */
const STALE_ROLE_CODES: readonly ClientErrorCode[] = ['NOT_IN_TEAM', 'FORBIDDEN'];
/** 펫 메뉴의 잠금이나 취합 상태가 서버와 어긋났다는 뜻의 오류. 이때는 요약(overview)을 다시 받게 한다. */
const MENU_STALE_CODES: readonly ClientErrorCode[] = [
  ...STALE_ROLE_CODES,
  ...COLLECTION_STALE_CODES,
  'WELFARE_CAPTURE_SIGN_CLOSED',
  'WELFARE_LEDGER_NOT_READY',
  'WELFARE_NOT_VERIFIED',
  'WELFARE_REVERIFY_REQUIRED',
  'WELFARE_BALANCE_PENDING',
];
const SESSION_REQUIRED_MESSAGE = '로그인이 필요합니다.';

/**
 * 복리후생비. 우리카드 아이디와 비밀번호는 이 프로세스의 수집기와 보관함에만 건넨다:
 * 서버로 보내지 않고, 렌더러로 돌려주지 않고, 기록하지 않는다.
 */
export function registerWelfareIpc(router: IpcRouter, ctx: IpcContext): void {
  const { endpoints, session, panel, welfare, welfareLocal } = ctx;

  /** 권한이 어긋났다는 오류면 내 정보와 복후비 메뉴를 새로 맞춘 뒤 결과를 그대로 돌려준다. */
  const call = async <T>(request: () => Promise<Result<T>>): Promise<Result<T>> => {
    const result = await session.guard(request);
    if (result.ok) return result;
    if (STALE_ROLE_CODES.includes(result.error.code)) await refreshMe(ctx);
    if (MENU_STALE_CODES.includes(result.error.code)) welfare.changed();
    return result;
  };

  /** 성공하면 느낌표가 달라질 수 있는 요청: 두 창이 요약을 다시 받게 한다. */
  const callAndNotify = async <T>(request: () => Promise<Result<T>>): Promise<Result<T>> => {
    const result = await call(request);
    if (result.ok) welfare.changed();
    return result;
  };

  // 펫 메뉴의 느낌표와 잠금용. 팀이 없으면 서버에 묻지 않는다.
  router.handle(IPC.welfareOverview, noPayloadSchema, async () => {
    const user = session.getUser();
    if (user && !user.team) return fail('NOT_IN_TEAM', NEEDS_TEAM_NOTICE);
    const result = await session.guard(() => endpoints.welfareOverview());
    if (result.ok && user) welfare.remember(user, result.data);
    else if (!result.ok && STALE_ROLE_CODES.includes(result.error.code)) await refreshMe(ctx);
    return result;
  });

  /** 서버의 계정 상태를 받아 이 PC의 상태(인증 중, 마지막 실패, 계정 저장 여부)를 덧씌운다. */
  const accountView = async (): Promise<Result<WelfareAccountView>> => {
    const account = await call(() => endpoints.welfareAccount());
    if (!account.ok) return account;
    const user = session.getUser();
    if (!user) return fail('UNAUTHORIZED', SESSION_REQUIRED_MESSAGE);
    return ok(await welfareLocal.accountView(user, account.data));
  };

  router.handle(IPC.welfareAccount, noPayloadSchema, accountView);
  // 인증은 이 PC에서 한다(1~2분). 시작만 하고 바로 돌아가며, 끝나면 welfare:changed로 알린다.
  router.handle(IPC.welfareVerify, welfareVerifySchema, async (input) => {
    // 팀이 없거나 세션이 끊겼으면 우리카드에 로그인해 보기 전에 돌려보낸다.
    const before = await accountView();
    const user = session.getUser();
    if (!before.ok) return before;
    if (!user) return fail('UNAUTHORIZED', SESSION_REQUIRED_MESSAGE);
    const started = await welfareLocal.verify.start(user, input);
    if (!started.ok) return started;
    return ok({ ...before.data, status: 'verifying' as const, lastFailure: null });
  });

  // 인증 해제: 서버가 받아들인 뒤에만 이 PC의 계정을 지운다(복후비 관리자는 서버가 거부한다).
  router.handle(IPC.welfareUnverify, noPayloadSchema, async () => {
    const user = session.getUser();
    if (!user) return fail('UNAUTHORIZED', SESSION_REQUIRED_MESSAGE);
    // 인증이 돌고 있으면 끝난 뒤에 해제해야 한다: 그 인증이 성공하면 다시 인증된 것으로 돌아가 버린다.
    if (welfareLocal.verify.stateOf(user.id).verifying) {
      return fail('WELFARE_VERIFY_IN_PROGRESS', VERIFY_IN_PROGRESS_MESSAGE);
    }
    const released = await call(() => endpoints.welfareUnverify());
    if (!released.ok) return released;
    welfareLocal.unverified(user.id);
    // 펫 메뉴의 잠금과 두 창의 요약을 미인증에 맞춘다.
    welfare.changed();
    return ok(await welfareLocal.accountView(user, released.data));
  });

  router.handle(IPC.welfareTransactions, welfareTransactionsQuerySchema, (input) =>
    call(() => endpoints.welfareTransactions(input)),
  );
  router.handle(IPC.welfareTransactionsAck, noPayloadSchema, () => call(() => endpoints.welfareAckTransactions()));
  router.handle(IPC.welfareSummary, noPayloadSchema, () => call(() => endpoints.welfareSummary()));
  router.handle(IPC.welfareCalendar, welfareMonthQuerySchema, ({ month }) =>
    call(() => endpoints.welfareCalendar(month)),
  );

  router.handle(IPC.welfareCapture, welfareMonthQuerySchema, ({ month }) => call(() => endpoints.welfareCapture(month)));
  router.handle(IPC.welfareCaptureImage, welfareMonthQuerySchema, ({ month }) =>
    call(() => endpoints.welfareCaptureImage(month)),
  );
  router.handle(IPC.welfareCaptureSign, welfareSignInputSchema, ({ month, strokes }) =>
    call(() => endpoints.welfareSignCapture(month, { strokes })),
  );

  router.handle(IPC.welfareAlarmsGet, noPayloadSchema, () => call(() => endpoints.welfareAlarms()));
  router.handle(IPC.welfareAlarmsSet, welfareAlarmsSchema, (input) => call(() => endpoints.welfareSetAlarms(input)));

  router.handle(IPC.welfareAdminMembers, noPayloadSchema, () => call(() => endpoints.welfareAdminMembers()));
  // 여기서의 WELFARE_NOT_VERIFIED는 "그 팀원이 인증하지 않았다"는 뜻이라 내 권한과는 상관없다.
  router.handle(IPC.welfareAdminPrevBalance, welfarePrevBalanceInputSchema, async ({ userId, amount }) => {
    const result = await session.guard(() => endpoints.welfareSetPrevBalance(userId, amount));
    // 잔액이 기입되면 그 사람(관리자 자신일 수도 있다)의 잠금이 풀린다: 메뉴를 새로 맞춘다.
    if (result.ok) welfare.changed();
    else if (STALE_ROLE_CODES.includes(result.error.code)) await refreshMe(ctx);
    return result;
  });
  router.handle(IPC.welfareAdminZeroPrevBalances, noPayloadSchema, async () => {
    const result = await session.guard(() => endpoints.welfareZeroPrevBalances());
    // 잔액이 없던 사람들의 잠금이 한꺼번에 풀린다: 메뉴를 새로 맞춘다.
    if (result.ok) welfare.changed();
    else if (STALE_ROLE_CODES.includes(result.error.code)) await refreshMe(ctx);
    return result;
  });
  router.handle(IPC.welfareAdminCreditGet, noPayloadSchema, () => call(() => endpoints.welfareAdminCredit()));
  router.handle(IPC.welfareAdminCreditSet, welfareCreditSchema, (input) =>
    call(() => endpoints.welfareSetAdminCredit(input)),
  );
  router.handle(IPC.welfareAdminCollectStatus, noPayloadSchema, () => call(() => endpoints.welfareCollectStatus()));

  // 슬랙 봇 토큰: 검증한 뒤 서버로 넘기기만 한다. 이 프로세스에 보관하지도, 기록하지도 않는다.
  router.handle(IPC.welfareAdminSlackGet, noPayloadSchema, () => call(() => endpoints.welfareSlack()));
  router.handle(IPC.welfareAdminSlackSet, welfareSlackTokenSchema, (input) =>
    call(() => endpoints.welfareSetSlackToken(input)),
  );
  router.handle(IPC.welfareAdminSlackClear, noPayloadSchema, () => call(() => endpoints.welfareClearSlackToken()));

  router.handle(IPC.welfareLedgerStatus, welfareMonthQuerySchema, ({ month }) =>
    call(() => endpoints.welfareLedgerStatus(month)),
  );
  registerCollectionIpc(router, {
    channels: WELFARE_COLLECTION_CHANNELS,
    endpoints: endpoints.welfareCollections,
    requestSchema: welfareCollectionRequestSchema,
    call,
    callAndNotify,
    saving: {
      panel,
      title: () => '지난 장부 엑셀 저장',
      fallbackName: () => '복리후생비_장부.xlsx',
      logTag: 'welfare-past-ledger-save',
    },
  });
  router.handle(IPC.welfareAdminCollectionMember, collectionMemberRefSchema, (input) =>
    call(() => endpoints.welfareCollectionMember(input)),
  );
  // 장부 엑셀: 서버에서 받아, 저장 창에서 고른 자리에 메인 프로세스가 쓴다. 렌더러는 파일에 닿지 않는다.
  router.handle(IPC.welfareLedgerDownload, welfareMonthQuerySchema, async ({ month }): Promise<Result<LedgerSaveResult>> => {
    const ledger = await call(() => endpoints.welfareLedger(month));
    if (!ledger.ok) return ledger;
    // 서버가 준 이름도 그대로 믿지 않는다.
    const fallback = ledgerFileName(month, session.getUser()?.team);
    const saved = await saveXlsx({
      panel,
      title: '장부 엑셀 저장',
      fileName: sanitizeFileName(ledger.data.fileName, fallback),
      base64: ledger.data.base64,
      logTag: 'welfare-ledger-save',
    });
    if (saved.kind === 'failed') return fail('INTERNAL', SAVE_FAILED_MESSAGE);
    if (saved.kind === 'cancelled') return ok({ saved: false, fileName: null, includedCount: 0, excludedNicknames: [] });
    return ok({
      saved: true,
      fileName: saved.fileName,
      includedCount: ledger.data.includedCount,
      excludedNicknames: ledger.data.excludedNicknames,
    });
  });

  router.on(IPC.welfareNotifyChanged, noPayloadSchema, () => welfare.changed());
}
