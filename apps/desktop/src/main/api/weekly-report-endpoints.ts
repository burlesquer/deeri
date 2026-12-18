import type {
  CollectionDetailDto,
  WeeklyReportCollectionRequest,
  WeeklyReportCompileKindRequest,
  WeeklyReportCompileProjectRequest,
  WeeklyReportCompileSummaryRequest,
  WeeklyReportEntryRequest,
  WeeklyReportImportRequest,
  WeeklyReportKindsRequest,
  WeeklyReportProjectsRequest,
  WeeklyReportSignRequest,
  WeeklyReportTeamDto,
  WelfareSlackTokenRequest,
} from '@deeri/shared';
import type { CollectionMemberRefInput } from '../../common/collection-payloads';
import type { WeeklyReportLedgerInput, WeeklyReportWeekInput } from '../../common/weekly-report-payloads';
import type { ApiClient } from './client';
import { collectionDetailDtoSchema } from './collection-dto';
import { collectionMemberPath, createCollectionEndpoints } from './collection-endpoints';
import {
  weeklyReportCollectionMemberDtoSchema,
  weeklyReportCompileDtoSchema,
  weeklyReportLedgerDtoSchema,
  weeklyReportMemberDetailDtoSchema,
  weeklyReportMineDtoSchema,
  weeklyReportOptionsDtoSchema,
  weeklyReportOverviewDtoSchema,
  weeklyReportPreviousDtoSchema,
  weeklyReportSignatureDtoSchema,
  weeklyReportStatusDtoSchema,
  weeklyReportTeamDtoSchema,
} from './weekly-report-dto';
import { welfareSlackDtoSchema } from './welfare-dto';

/** 엑셀은 응답이 크고, 봇 토큰 등록은 서버가 슬랙을 실제로 불러 보느라 오래 걸린다. */
const SLOW_REQUEST_TIMEOUT_MS = 30_000;

const ROOT = '/weekly-report';
const COLLECTIONS = `${ROOT}/admin/collections`;
const entryPath = (id: string): string => `${ROOT}/entries/${encodeURIComponent(id)}`;
const weekQuery = ({ week }: WeeklyReportWeekInput): Record<string, string> => (week ? { week } : {});

/** 주간보고서 엔드포인트. 목록은 @deeri/shared weekly-report.ts 맨 위의 문서 주석을 따른다. */
export function createWeeklyReportEndpoints(client: ApiClient) {
  const mine = { schema: weeklyReportMineDtoSchema, auth: true } as const;
  const team = { schema: weeklyReportTeamDtoSchema, auth: true } as const;
  const compile = { schema: weeklyReportCompileDtoSchema, auth: true } as const;
  const options = { schema: weeklyReportOptionsDtoSchema, auth: true } as const;
  const slack = { schema: welfareSlackDtoSchema, auth: true } as const;

  return {
    weeklyReportOverview: () =>
      client.request({ method: 'GET', path: `${ROOT}/overview`, schema: weeklyReportOverviewDtoSchema, auth: true }),
    weeklyReportMine: (input: WeeklyReportWeekInput) =>
      client.request({ method: 'GET', path: `${ROOT}/mine`, query: weekQuery(input), ...mine }),
    weeklyReportCreateEntry: ({ week }: WeeklyReportWeekInput, body: WeeklyReportEntryRequest) =>
      client.request({ method: 'POST', path: `${ROOT}/entries`, query: weekQuery({ week }), body, ...mine }),
    weeklyReportUpdateEntry: (id: string, body: WeeklyReportEntryRequest) =>
      client.request({ method: 'PUT', path: entryPath(id), body, ...mine }),
    weeklyReportDeleteEntry: (id: string) => client.request({ method: 'DELETE', path: entryPath(id), ...mine }),
    weeklyReportPrevious: (input: WeeklyReportWeekInput) =>
      client.request({
        method: 'GET',
        path: `${ROOT}/previous`,
        query: weekQuery(input),
        schema: weeklyReportPreviousDtoSchema,
        auth: true,
      }),
    weeklyReportImport: ({ week, ...body }: WeeklyReportWeekInput & WeeklyReportImportRequest) =>
      client.request({ method: 'POST', path: `${ROOT}/import`, query: weekQuery({ week }), body, ...mine }),
    weeklyReportSign: ({ week, ...body }: WeeklyReportWeekInput & WeeklyReportSignRequest) =>
      client.request({ method: 'POST', path: `${ROOT}/sign`, query: weekQuery({ week }), body, ...mine }),
    weeklyReportSignature: (input: WeeklyReportWeekInput) =>
      client.request({
        method: 'GET',
        path: `${ROOT}/signature`,
        query: weekQuery(input),
        schema: weeklyReportSignatureDtoSchema,
        auth: true,
      }),
    weeklyReportStatus: (input: WeeklyReportWeekInput) =>
      client.request({
        method: 'GET',
        path: `${ROOT}/status`,
        query: weekQuery(input),
        schema: weeklyReportStatusDtoSchema,
        auth: true,
      }),

    weeklyReportTeam: (input: WeeklyReportWeekInput) =>
      client.request({ method: 'GET', path: `${ROOT}/admin/team`, query: weekQuery(input), ...team }),
    weeklyReportMember: ({ userId, ...input }: WeeklyReportWeekInput & { userId: string }) =>
      client.request({
        method: 'GET',
        path: `${ROOT}/admin/member`,
        query: { ...weekQuery(input), userId },
        schema: weeklyReportMemberDetailDtoSchema,
        auth: true,
      }),
    weeklyReportCollections: createCollectionEndpoints<WeeklyReportCollectionRequest, WeeklyReportTeamDto, CollectionDetailDto>(
      client,
      COLLECTIONS,
      { view: weeklyReportTeamDtoSchema, detail: collectionDetailDtoSchema },
    ),
    weeklyReportCollectionMember: (input: CollectionMemberRefInput) =>
      client.request({
        method: 'GET',
        path: collectionMemberPath(COLLECTIONS, input),
        schema: weeklyReportCollectionMemberDtoSchema,
        auth: true,
      }),
    weeklyReportCompile: (input: WeeklyReportWeekInput) =>
      client.request({ method: 'GET', path: `${ROOT}/admin/compile`, query: weekQuery(input), ...compile }),
    weeklyReportSaveProject: (body: WeeklyReportCompileProjectRequest) =>
      client.request({ method: 'PUT', path: `${ROOT}/admin/compile/project`, body, ...compile }),
    weeklyReportSaveSummary: (body: WeeklyReportCompileSummaryRequest) =>
      client.request({ method: 'PUT', path: `${ROOT}/admin/compile/summary`, body, ...compile }),
    weeklyReportSetKind: (body: WeeklyReportCompileKindRequest) =>
      client.request({ method: 'PUT', path: `${ROOT}/admin/compile/kind`, body, ...compile }),
    weeklyReportLedger: ({ kind, ...input }: WeeklyReportLedgerInput) =>
      client.request({
        method: 'GET',
        path: `${ROOT}/admin/ledger/${kind}`,
        query: weekQuery(input),
        schema: weeklyReportLedgerDtoSchema,
        auth: true,
        timeoutMs: SLOW_REQUEST_TIMEOUT_MS,
      }),
    weeklyReportOptions: () => client.request({ method: 'GET', path: `${ROOT}/admin/options`, ...options }),
    weeklyReportSetProjects: (body: WeeklyReportProjectsRequest) =>
      client.request({ method: 'PUT', path: `${ROOT}/admin/projects`, body, ...options }),
    weeklyReportSetKinds: (body: WeeklyReportKindsRequest) =>
      client.request({ method: 'PUT', path: `${ROOT}/admin/kinds`, body, ...options }),
    weeklyReportSlack: () => client.request({ method: 'GET', path: `${ROOT}/admin/slack`, ...slack }),
    weeklyReportSetSlackToken: (body: WelfareSlackTokenRequest) =>
      client.request({ method: 'PUT', path: `${ROOT}/admin/slack`, body, ...slack, timeoutMs: SLOW_REQUEST_TIMEOUT_MS }),
    weeklyReportClearSlackToken: () => client.request({ method: 'DELETE', path: `${ROOT}/admin/slack`, ...slack }),
  };
}
