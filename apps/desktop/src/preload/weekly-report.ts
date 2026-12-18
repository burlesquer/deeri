import { IPC, WEEKLY_REPORT_COLLECTION_CHANNELS, type IpcChannel } from '../common/ipc';
import type { WeeklyReportApi } from '../common/weekly-report-api';
import { createCollectionAdminApi } from './collections';

export interface WeeklyReportBridge {
  invoke: <T>(channel: IpcChannel, payload?: unknown) => Promise<T>;
  send: (channel: IpcChannel, payload?: unknown) => void;
  subscribe: <T>(channel: IpcChannel, listener: (value: T) => void) => () => void;
}

/** `window.deeri.weeklyReport`. preload/index.ts가 길어지지 않게 따로 둔다. 정해진 채널만 부른다. */
export function createWeeklyReportApi({ invoke, send, subscribe }: WeeklyReportBridge): WeeklyReportApi {
  return {
    overview: () => invoke(IPC.weeklyReportOverview),
    mine: (input) => invoke(IPC.weeklyReportMine, input),
    createEntry: (input) => invoke(IPC.weeklyReportEntryCreate, input),
    updateEntry: (input) => invoke(IPC.weeklyReportEntryUpdate, input),
    removeEntry: (input) => invoke(IPC.weeklyReportEntryDelete, input),
    previous: (input) => invoke(IPC.weeklyReportPrevious, input),
    importEntries: (input) => invoke(IPC.weeklyReportImport, input),
    sign: (input) => invoke(IPC.weeklyReportSign, input),
    signature: (input) => invoke(IPC.weeklyReportSignature, input),
    status: (input) => invoke(IPC.weeklyReportStatus, input),
    team: (input) => invoke(IPC.weeklyReportAdminTeam, input),
    member: (input) => invoke(IPC.weeklyReportAdminMember, input),
    ...createCollectionAdminApi(invoke, WEEKLY_REPORT_COLLECTION_CHANNELS),
    collectionMember: (input) => invoke(IPC.weeklyReportAdminCollectionMember, input),
    compile: (input) => invoke(IPC.weeklyReportAdminCompile, input),
    saveProject: (input) => invoke(IPC.weeklyReportAdminCompileProject, input),
    saveSummary: (input) => invoke(IPC.weeklyReportAdminCompileSummary, input),
    setKind: (input) => invoke(IPC.weeklyReportAdminCompileKind, input),
    downloadLedger: (input) => invoke(IPC.weeklyReportAdminLedgerDownload, input),
    options: () => invoke(IPC.weeklyReportAdminOptions),
    setProjects: (input) => invoke(IPC.weeklyReportAdminProjectsSet, input),
    setKinds: (input) => invoke(IPC.weeklyReportAdminKindsSet, input),
    slack: () => invoke(IPC.weeklyReportAdminSlackGet),
    setSlackToken: (input) => invoke(IPC.weeklyReportAdminSlackSet, input),
    clearSlackToken: () => invoke(IPC.weeklyReportAdminSlackClear),
    notifyChanged: () => send(IPC.weeklyReportNotifyChanged),
    onChanged: (listener) => subscribe<undefined>(IPC.weeklyReportChanged, () => listener()),
  };
}
