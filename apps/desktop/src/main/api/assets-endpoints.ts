import type {
  AssetConfirmRequest,
  AssetItemRequest,
  AssetMemberRequest,
  AssetOptionsRequest,
  WelfareSlackTokenRequest,
} from '@deeri/shared';
import type { ApiClient } from './client';
import {
  assetLedgerDtoSchema,
  assetListDtoSchema,
  assetMemberDetailDtoSchema,
  assetOptionsDtoSchema,
  assetOverviewDtoSchema,
  assetSignatureDtoSchema,
  assetTeamDtoSchema,
} from './assets-dto';
import { welfareSlackDtoSchema } from './welfare-dto';

/** 관리대장 파일은 응답이 크고, 봇 토큰 등록과 취합 알림은 서버가 슬랙을 실제로 불러 보느라 오래 걸린다. */
const SLOW_REQUEST_TIMEOUT_MS = 30_000;

const itemPath = (id: string): string => `/assets/items/${encodeURIComponent(id)}`;

/** 팀 자산 엔드포인트. 목록은 @deeri/shared assets.ts 맨 위의 문서 주석을 따른다. */
export function createAssetEndpoints(client: ApiClient) {
  const list = { schema: assetListDtoSchema, auth: true } as const;
  const overview = { schema: assetOverviewDtoSchema, auth: true } as const;
  const options = { schema: assetOptionsDtoSchema, auth: true } as const;
  const team = { schema: assetTeamDtoSchema, auth: true } as const;
  const slack = { schema: welfareSlackDtoSchema, auth: true } as const;

  return {
    assetOverview: () => client.request({ method: 'GET', path: '/assets/overview', ...overview }),
    assetOptions: () => client.request({ method: 'GET', path: '/assets/options', ...options }),
    assetSetOptions: (body: AssetOptionsRequest) =>
      client.request({ method: 'PUT', path: '/assets/options', body, ...options }),
    assetMine: () => client.request({ method: 'GET', path: '/assets/mine', ...list }),
    assetCreateItem: (body: AssetItemRequest) =>
      client.request({ method: 'POST', path: '/assets/items', body, ...list }),
    assetUpdateItem: (id: string, body: AssetItemRequest) =>
      client.request({ method: 'PUT', path: itemPath(id), body, ...list }),
    assetDeleteItem: (id: string) => client.request({ method: 'DELETE', path: itemPath(id), ...list }),
    assetConfirm: (body: AssetConfirmRequest) =>
      client.request({ method: 'POST', path: '/assets/confirm', body, ...overview }),
    assetSignature: () =>
      client.request({ method: 'GET', path: '/assets/signature', schema: assetSignatureDtoSchema, auth: true }),
    assetTeam: () => client.request({ method: 'GET', path: '/assets/admin/team', ...team }),
    assetMember: ({ userId }: AssetMemberRequest) =>
      client.request({
        method: 'GET',
        path: '/assets/admin/member',
        query: { userId },
        schema: assetMemberDetailDtoSchema,
        auth: true,
      }),
    assetSendCollection: () =>
      client.request({ method: 'POST', path: '/assets/admin/collection', ...team, timeoutMs: SLOW_REQUEST_TIMEOUT_MS }),
    assetLedger: () =>
      client.request({
        method: 'GET',
        path: '/assets/admin/ledger',
        schema: assetLedgerDtoSchema,
        auth: true,
        timeoutMs: SLOW_REQUEST_TIMEOUT_MS,
      }),
    assetSlack: () => client.request({ method: 'GET', path: '/assets/admin/slack', ...slack }),
    assetSetSlackToken: (body: WelfareSlackTokenRequest) =>
      client.request({
        method: 'PUT',
        path: '/assets/admin/slack',
        body,
        ...slack,
        timeoutMs: SLOW_REQUEST_TIMEOUT_MS,
      }),
    assetClearSlackToken: () => client.request({ method: 'DELETE', path: '/assets/admin/slack', ...slack }),
  };
}
