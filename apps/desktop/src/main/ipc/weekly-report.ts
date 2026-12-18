import {
  weeklyReportCollectionRequestSchema,
  weeklyReportCompileKindSchema,
  weeklyReportCompileProjectSchema,
  weeklyReportCompileSummarySchema,
  weeklyReportKindsSchema,
  weeklyReportMemberQuerySchema,
  weeklyReportProjectsSchema,
  welfareSlackTokenSchema,
  type CollectionLedgerKind,
} from '@deeri/shared';
import { collectionMemberRefSchema } from '../../common/collection-payloads';
import { sanitizeFileName } from '../../common/file-name';
import { IPC, WEEKLY_REPORT_COLLECTION_CHANNELS } from '../../common/ipc';
import { noPayloadSchema } from '../../common/payloads';
import { fail, ok, type ClientErrorCode, type Result } from '../../common/result';
import { NEEDS_TEAM_FOR_WEEKLY_REPORT_NOTICE } from '../../common/weekly-report-access';
import {
  weeklyReportEntryCreateSchema,
  weeklyReportEntryRefSchema,
  weeklyReportEntryUpdateSchema,
  weeklyReportImportInputSchema,
  weeklyReportLedgerInputSchema,
  weeklyReportSignInputSchema,
  weeklyReportWeekInputSchema,
  type WeeklyReportLedgerInput,
  type WeeklyReportLedgerSaveResult,
} from '../../common/weekly-report-payloads';
import { COLLECTION_STALE_CODES, registerCollectionIpc } from './collections';
import { refreshMe, type IpcContext } from './context';
import type { IpcRouter } from './router';
import { SAVE_FAILED_MESSAGE, saveXlsx } from './save-xlsx';

/** 화면이 알고 있는 내 소속이나 역할이 서버와 어긋났다는 뜻의 오류. 이때는 /me를 다시 받는다. */
const STALE_ROLE_CODES: readonly ClientErrorCode[] = ['NOT_IN_TEAM', 'FORBIDDEN'];
/** 화면이 알던 취합 상태가 서버와 어긋났다는 뜻의 오류. 이때는 요약을 다시 받게 한다. */
const OVERVIEW_STALE_CODES: readonly ClientErrorCode[] = [
  ...STALE_ROLE_CODES,
  ...COLLECTION_STALE_CODES,
  'WEEKLY_REPORT_CLOSED',
  'WEEKLY_REPORT_LOCKED',
  'WEEKLY_REPORT_LEDGER_NOT_READY',
];

type LedgerKind = WeeklyReportLedgerInput['kind'];
const LEDGER_TITLES: Readonly<Record<LedgerKind, string>> = {
  detail: '개인별 엑셀 저장',
  final: '최종 엑셀 저장',
};
/** 서버가 준 이름을 쓸 수 없을 때의 이름 */
const LEDGER_FALLBACK_NAMES: Readonly<Record<LedgerKind, string>> = {
  detail: '주간보고_상세.xlsx',
  final: '주간보고.xlsx',
};

/** 지난 취합의 엑셀은 세 기능이 같은 이름(main·final)으로 부른다. */
const PAST_LEDGERS: Readonly<Record<CollectionLedgerKind, LedgerKind>> = { main: 'detail', final: 'final' };

type Call = <T>(request: () => Promise<Result<T>>) => Promise<Result<T>>;

/** 주간보고서. 서버에 그대로 전하고, 느낌표가 바뀌는 일이 생기면 두 창에 알린다. */
export function registerWeeklyReportIpc(router: IpcRouter, ctx: IpcContext): void {
  const { session, weeklyReport } = ctx;

  const call: Call = async (request) => {
    const result = await session.guard(request);
    if (result.ok) return result;
    if (STALE_ROLE_CODES.includes(result.error.code)) await refreshMe(ctx);
    if (OVERVIEW_STALE_CODES.includes(result.error.code)) weeklyReport.changed();
    return result;
  };

  /** 성공하면 느낌표가 달라질 수 있는 요청: 펫 메뉴가 요약을 다시 받게 한다. */
  const callAndNotify: Call = async (request) => {
    const result = await call(request);
    if (result.ok) weeklyReport.changed();
    return result;
  };

  registerMemberIpc(router, ctx, call, callAndNotify);
  registerCollectIpc(router, ctx, call, callAndNotify);
  registerSettingsIpc(router, ctx, call);
  router.on(IPC.weeklyReportNotifyChanged, noPayloadSchema, () => weeklyReport.changed());
}

/** 작성과 현황: 팀원 누구나 */
function registerMemberIpc(router: IpcRouter, ctx: IpcContext, call: Call, callAndNotify: Call): void {
  const { endpoints, session } = ctx;

  // 펫 메뉴의 느낌표용. 팀이 없으면 서버에 묻지 않는다.
  router.handle(IPC.weeklyReportOverview, noPayloadSchema, async () => {
    const user = session.getUser();
    if (user && !user.team) return fail('NOT_IN_TEAM', NEEDS_TEAM_FOR_WEEKLY_REPORT_NOTICE);
    const result = await session.guard(() => endpoints.weeklyReportOverview());
    if (!result.ok && STALE_ROLE_CODES.includes(result.error.code)) await refreshMe(ctx);
    return result;
  });

  router.handle(IPC.weeklyReportMine, weeklyReportWeekInputSchema, (input) => call(() => endpoints.weeklyReportMine(input)));
  // 추가·수정·삭제: 서명한 뒤라면 서명이 풀려 느낌표가 다시 붙는다.
  router.handle(IPC.weeklyReportEntryCreate, weeklyReportEntryCreateSchema, ({ entry, ...input }) =>
    callAndNotify(() => endpoints.weeklyReportCreateEntry(input, entry)),
  );
  router.handle(IPC.weeklyReportEntryUpdate, weeklyReportEntryUpdateSchema, ({ id, entry }) =>
    callAndNotify(() => endpoints.weeklyReportUpdateEntry(id, entry)),
  );
  router.handle(IPC.weeklyReportEntryDelete, weeklyReportEntryRefSchema, ({ id }) =>
    callAndNotify(() => endpoints.weeklyReportDeleteEntry(id)),
  );
  router.handle(IPC.weeklyReportPrevious, weeklyReportWeekInputSchema, (input) => call(() => endpoints.weeklyReportPrevious(input)));
  router.handle(IPC.weeklyReportImport, weeklyReportImportInputSchema, (input) =>
    callAndNotify(() => endpoints.weeklyReportImport(input)),
  );
  router.handle(IPC.weeklyReportSign, weeklyReportSignInputSchema, (input) => callAndNotify(() => endpoints.weeklyReportSign(input)));
  router.handle(IPC.weeklyReportSignature, weeklyReportWeekInputSchema, (input) =>
    call(() => endpoints.weeklyReportSignature(input)),
  );
  router.handle(IPC.weeklyReportStatus, weeklyReportWeekInputSchema, (input) => call(() => endpoints.weeklyReportStatus(input)));
}

/** 취합과 정리, 엑셀: 주간보고서 관리자만 (서버가 다시 확인한다) */
function registerCollectIpc(router: IpcRouter, ctx: IpcContext, call: Call, callAndNotify: Call): void {
  const { endpoints, panel } = ctx;

  router.handle(IPC.weeklyReportAdminTeam, weeklyReportWeekInputSchema, (input) => call(() => endpoints.weeklyReportTeam(input)));
  router.handle(IPC.weeklyReportAdminMember, weeklyReportMemberQuerySchema, (input) =>
    call(() => endpoints.weeklyReportMember(input)),
  );
  registerCollectionIpc(router, {
    channels: WEEKLY_REPORT_COLLECTION_CHANNELS,
    endpoints: endpoints.weeklyReportCollections,
    requestSchema: weeklyReportCollectionRequestSchema,
    call,
    callAndNotify,
    saving: {
      panel,
      title: (kind) => LEDGER_TITLES[PAST_LEDGERS[kind]],
      fallbackName: (kind) => LEDGER_FALLBACK_NAMES[PAST_LEDGERS[kind]],
      logTag: 'weekly-report-past-ledger-save',
    },
  });
  router.handle(IPC.weeklyReportAdminCollectionMember, collectionMemberRefSchema, (input) =>
    call(() => endpoints.weeklyReportCollectionMember(input)),
  );
  router.handle(IPC.weeklyReportAdminCompile, weeklyReportWeekInputSchema, (input) =>
    call(() => endpoints.weeklyReportCompile(input)),
  );
  router.handle(IPC.weeklyReportAdminCompileProject, weeklyReportCompileProjectSchema, (input) =>
    call(() => endpoints.weeklyReportSaveProject(input)),
  );
  router.handle(IPC.weeklyReportAdminCompileSummary, weeklyReportCompileSummarySchema, (input) =>
    call(() => endpoints.weeklyReportSaveSummary(input)),
  );
  router.handle(IPC.weeklyReportAdminCompileKind, weeklyReportCompileKindSchema, (input) =>
    call(() => endpoints.weeklyReportSetKind(input)),
  );

  // 엑셀: 서버에서 받아, 저장 창에서 고른 자리에 메인 프로세스가 쓴다. (복후비 장부와 같은 길)
  router.handle(
    IPC.weeklyReportAdminLedgerDownload,
    weeklyReportLedgerInputSchema,
    async (input): Promise<Result<WeeklyReportLedgerSaveResult>> => {
      const ledger = await call(() => endpoints.weeklyReportLedger(input));
      if (!ledger.ok) return ledger;
      const saved = await saveXlsx({
        panel,
        title: LEDGER_TITLES[input.kind],
        // 서버가 준 이름도 그대로 믿지 않는다.
        fileName: sanitizeFileName(ledger.data.fileName, LEDGER_FALLBACK_NAMES[input.kind]),
        base64: ledger.data.base64,
        logTag: 'weekly-report-ledger-save',
      });
      if (saved.kind === 'failed') return fail('INTERNAL', SAVE_FAILED_MESSAGE);
      return ok(saved.kind === 'saved' ? { saved: true, fileName: saved.fileName } : { saved: false, fileName: null });
    },
  );
}

/** 관리자 설정: 프로젝트, 업무 구분, 슬랙 봇 */
function registerSettingsIpc(router: IpcRouter, ctx: IpcContext, call: Call): void {
  const { endpoints } = ctx;

  router.handle(IPC.weeklyReportAdminOptions, noPayloadSchema, () => call(() => endpoints.weeklyReportOptions()));
  router.handle(IPC.weeklyReportAdminProjectsSet, weeklyReportProjectsSchema, (input) =>
    call(() => endpoints.weeklyReportSetProjects(input)),
  );
  router.handle(IPC.weeklyReportAdminKindsSet, weeklyReportKindsSchema, (input) =>
    call(() => endpoints.weeklyReportSetKinds(input)),
  );

  // 슬랙 봇 토큰: 검증한 뒤 서버로 넘기기만 한다. 이 프로세스에 보관하지도, 기록하지도 않는다.
  router.handle(IPC.weeklyReportAdminSlackGet, noPayloadSchema, () => call(() => endpoints.weeklyReportSlack()));
  router.handle(IPC.weeklyReportAdminSlackSet, welfareSlackTokenSchema, (input) =>
    call(() => endpoints.weeklyReportSetSlackToken(input)),
  );
  router.handle(IPC.weeklyReportAdminSlackClear, noPayloadSchema, () => call(() => endpoints.weeklyReportClearSlackToken()));
}
