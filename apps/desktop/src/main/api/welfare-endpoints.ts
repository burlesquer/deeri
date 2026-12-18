import type {
  CollectionDetailDto,
  WelfareAlarmsDto,
  WelfareCaptureUpload,
  WelfareCollectFailure,
  WelfareCollectionRequest,
  WelfareCollectUpload,
  WelfareCreditRequest,
  WelfareLedgerStatusDto,
  WelfareManagerAssignRequest,
  WelfareSignRequest,
  WelfareSlackTokenRequest,
  WelfareTransactionsQuery,
  WelfareVerifiedReport,
} from '@deeri/shared';
import type { CollectionMemberRefInput } from '../../common/collection-payloads';
import type { ApiClient } from './client';
import { collectionDetailDtoSchema } from './collection-dto';
import { collectionMemberPath, createCollectionEndpoints } from './collection-endpoints';
import { doneSchema, teamDtoSchema } from './dto';
import {
  welfareAccountDtoSchema,
  welfareAdminMembersDtoSchema,
  welfareAlarmsDtoSchema,
  welfareCalendarDtoSchema,
  welfareCaptureDtoSchema,
  welfareCaptureImageDtoSchema,
  welfareCollectionMemberDtoSchema,
  welfareCollectPlanDtoSchema,
  welfareCollectResultDtoSchema,
  welfareCollectStatusDtoSchema,
  welfareCreditDtoSchema,
  welfareLedgerDtoSchema,
  welfareLedgerStatusDtoSchema,
  welfareOverviewDtoSchema,
  welfareSlackDtoSchema,
  welfareSummaryDtoSchema,
  welfareTransactionsDtoSchema,
} from './welfare-dto';

/** 전체 화면 캡처와 장부 파일은 응답이 크고, 봇 토큰 등록은 서버가 슬랙을 실제로 불러 보느라 오래 걸린다. */
const LARGE_RESPONSE_TIMEOUT_MS = 30_000;
const COLLECTIONS = '/welfare/admin/collections';
/** 월 캡처 PNG(수 MB)를 base64로 올린다. */
const CAPTURE_UPLOAD_TIMEOUT_MS = 60_000;

/** 생략한 값은 쿼리에 넣지 않는다: 서버가 기본 기간(이번 달 1일 ~ 오늘)을 쓴다. */
const periodQuery = ({ from, to }: WelfareTransactionsQuery): Record<string, string> => ({
  ...(from ? { from } : {}),
  ...(to ? { to } : {}),
});

/** 복리후생비 엔드포인트. 목록은 @deeri/shared welfare.ts 맨 아래의 문서 주석을 따른다. */
export function createWelfareEndpoints(client: ApiClient) {
  return {
    welfareOverview: () =>
      client.request({ method: 'GET', path: '/welfare/overview', schema: welfareOverviewDtoSchema, auth: true }),
    welfareAccount: () =>
      client.request({ method: 'GET', path: '/welfare/account', schema: welfareAccountDtoSchema, auth: true }),
    welfareUnverify: () =>
      client.request({ method: 'DELETE', path: '/welfare/account', schema: welfareAccountDtoSchema, auth: true }),
    // ----- 수집(PC -> 서버): 우리카드 아이디와 비밀번호는 여기로 오지 않는다. 가린 아이디와 결과만 보낸다. -----
    welfareReportVerified: (body: WelfareVerifiedReport) =>
      client.request({
        method: 'POST',
        path: '/welfare/account/verified',
        body,
        schema: welfareAccountDtoSchema,
        auth: true,
      }),
    welfareCollectPlan: () =>
      client.request({ method: 'GET', path: '/welfare/collect/plan', schema: welfareCollectPlanDtoSchema, auth: true }),
    welfareCollectUpload: (body: WelfareCollectUpload) =>
      client.request({
        method: 'POST',
        path: '/welfare/collect',
        body,
        schema: welfareCollectResultDtoSchema,
        auth: true,
        timeoutMs: LARGE_RESPONSE_TIMEOUT_MS,
      }),
    welfareCaptureUpload: (body: WelfareCaptureUpload) =>
      client.request({
        method: 'POST',
        path: '/welfare/collect/capture',
        body,
        schema: doneSchema,
        auth: true,
        timeoutMs: CAPTURE_UPLOAD_TIMEOUT_MS,
      }),
    welfareReportFailure: (body: WelfareCollectFailure) =>
      client.request({
        method: 'POST',
        path: '/welfare/collect/failure',
        body,
        schema: welfareAccountDtoSchema,
        auth: true,
      }),
    welfareTransactions: (query: WelfareTransactionsQuery) =>
      client.request({
        method: 'GET',
        path: '/welfare/transactions',
        query: periodQuery(query),
        schema: welfareTransactionsDtoSchema,
        auth: true,
      }),
    welfareAckTransactions: () =>
      client.request({ method: 'POST', path: '/welfare/transactions/ack', schema: doneSchema, auth: true }),
    welfareSummary: () =>
      client.request({ method: 'GET', path: '/welfare/summary', schema: welfareSummaryDtoSchema, auth: true }),
    welfareCalendar: (month: string) =>
      client.request({
        method: 'GET',
        path: '/welfare/calendar',
        query: { month },
        schema: welfareCalendarDtoSchema,
        auth: true,
      }),
    welfareCapture: (month: string) =>
      client.request({
        method: 'GET',
        path: '/welfare/captures',
        query: { month },
        schema: welfareCaptureDtoSchema,
        auth: true,
      }),
    welfareCaptureImage: (month: string) =>
      client.request({
        method: 'GET',
        path: '/welfare/captures/image',
        query: { month },
        schema: welfareCaptureImageDtoSchema,
        auth: true,
        timeoutMs: LARGE_RESPONSE_TIMEOUT_MS,
      }),
    welfareSignCapture: (month: string, body: WelfareSignRequest) =>
      client.request({
        method: 'POST',
        path: '/welfare/captures/sign',
        query: { month },
        body,
        schema: welfareCaptureDtoSchema,
        auth: true,
        timeoutMs: LARGE_RESPONSE_TIMEOUT_MS,
      }),
    welfareAlarms: () =>
      client.request({ method: 'GET', path: '/welfare/alarms', schema: welfareAlarmsDtoSchema, auth: true }),
    welfareSetAlarms: (body: WelfareAlarmsDto) =>
      client.request({ method: 'PUT', path: '/welfare/alarms', body, schema: welfareAlarmsDtoSchema, auth: true }),
    welfareAdminMembers: () =>
      client.request({
        method: 'GET',
        path: '/welfare/admin/members',
        schema: welfareAdminMembersDtoSchema,
        auth: true,
      }),
    welfareSetPrevBalance: (userId: string, amount: number) =>
      client.request({
        method: 'PUT',
        path: `/welfare/admin/members/${encodeURIComponent(userId)}/prev-balance`,
        body: { amount },
        schema: welfareAdminMembersDtoSchema,
        auth: true,
      }),
    welfareZeroPrevBalances: () =>
      client.request({
        method: 'POST',
        path: '/welfare/admin/prev-balances/zero',
        schema: welfareAdminMembersDtoSchema,
        auth: true,
      }),
    welfareAdminCredit: () =>
      client.request({ method: 'GET', path: '/welfare/admin/credit', schema: welfareCreditDtoSchema, auth: true }),
    welfareSetAdminCredit: (body: WelfareCreditRequest) =>
      client.request({
        method: 'PUT',
        path: '/welfare/admin/credit',
        body,
        schema: welfareCreditDtoSchema,
        auth: true,
      }),
    welfareCollectStatus: () =>
      client.request({
        method: 'GET',
        path: '/welfare/admin/collect-status',
        schema: welfareCollectStatusDtoSchema,
        auth: true,
      }),
    welfareSlack: () =>
      client.request({ method: 'GET', path: '/welfare/admin/slack', schema: welfareSlackDtoSchema, auth: true }),
    welfareSetSlackToken: (body: WelfareSlackTokenRequest) =>
      client.request({
        method: 'PUT',
        path: '/welfare/admin/slack',
        body,
        schema: welfareSlackDtoSchema,
        auth: true,
        timeoutMs: LARGE_RESPONSE_TIMEOUT_MS,
      }),
    welfareClearSlackToken: () =>
      client.request({ method: 'DELETE', path: '/welfare/admin/slack', schema: welfareSlackDtoSchema, auth: true }),
    welfareLedger: (month: string) =>
      client.request({
        method: 'GET',
        path: '/welfare/admin/ledger',
        query: { month },
        schema: welfareLedgerDtoSchema,
        auth: true,
        timeoutMs: LARGE_RESPONSE_TIMEOUT_MS,
      }),
    welfareLedgerStatus: (month: string) =>
      client.request({
        method: 'GET',
        path: '/welfare/admin/ledger/status',
        query: { month },
        schema: welfareLedgerStatusDtoSchema,
        auth: true,
      }),
    welfareCollections: createCollectionEndpoints<WelfareCollectionRequest, WelfareLedgerStatusDto, CollectionDetailDto>(
      client,
      COLLECTIONS,
      { view: welfareLedgerStatusDtoSchema, detail: collectionDetailDtoSchema },
    ),
    welfareCollectionMember: (input: CollectionMemberRefInput) =>
      client.request({
        method: 'GET',
        path: collectionMemberPath(COLLECTIONS, input),
        schema: welfareCollectionMemberDtoSchema,
        auth: true,
        timeoutMs: LARGE_RESPONSE_TIMEOUT_MS,
      }),
    assignWelfareManager: (body: WelfareManagerAssignRequest) =>
      client.request({
        method: 'POST',
        path: '/teams/mine/welfare-manager',
        body,
        schema: teamDtoSchema,
        auth: true,
      }),
  };
}
