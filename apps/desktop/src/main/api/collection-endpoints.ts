import type {
  AutoCollectionDto,
  AutoCollectionSettings,
  CollectionDetailDto,
  CollectionLedgerDto,
  CollectionListDto,
} from '@deeri/shared';
import type { z } from 'zod';
import type {
  CollectionDeadlineInput,
  CollectionLedgerInput,
  CollectionMemberRefInput,
  CollectionRefInput,
} from '../../common/collection-payloads';
import type { Result } from '../../common/result';
import type { ApiClient } from './client';
import { autoCollectionDtoSchema, collectionLedgerDtoSchema, collectionListDtoSchema } from './collection-dto';

/** 요청·기한 변경·회수는 서버가 슬랙 DM을 실제로 보내느라 오래 걸린다. */
const SLOW_REQUEST_TIMEOUT_MS = 30_000;

type Schema<T> = z.ZodType<T, z.ZodTypeDef, unknown>;

export interface CollectionEndpoints<RequestBody, View, Detail extends CollectionDetailDto> {
  list(): Promise<Result<CollectionListDto>>;
  request(body: RequestBody): Promise<Result<View>>;
  detail(input: CollectionRefInput): Promise<Result<Detail>>;
  changeDeadline(input: CollectionDeadlineInput): Promise<Result<View>>;
  recall(input: CollectionRefInput): Promise<Result<View>>;
  ledger(input: CollectionLedgerInput): Promise<Result<CollectionLedgerDto>>;
  auto(): Promise<Result<AutoCollectionDto>>;
  saveAuto(body: AutoCollectionSettings): Promise<Result<AutoCollectionDto>>;
}

/** 취합 하나(와 그때의 한 사람)의 경로. root 예: '/weekly-report/admin/collections' */
export const collectionPath = (root: string, { id }: CollectionRefInput): string => `${root}/${encodeURIComponent(id)}`;
export const collectionMemberPath = (root: string, { id, userId }: CollectionMemberRefInput): string =>
  `${collectionPath(root, { id })}/members/${encodeURIComponent(userId)}`;

/** 자동 취합 요청의 경로: 취합 목록 옆에 있다('/assets/admin/collections' -> '/assets/admin/auto-collection'). */
export const autoCollectionPath = (root: string): string => root.replace(/collections$/, 'auto-collection');

/** 세 기능이 같은 경로 모양을 쓴다. 앞 경로와 응답 모양만 다르다. */
export function createCollectionEndpoints<RequestBody, View, Detail extends CollectionDetailDto>(
  client: ApiClient,
  root: string,
  schemas: { view: Schema<View>; detail: Schema<Detail> },
): CollectionEndpoints<RequestBody, View, Detail> {
  const view = { schema: schemas.view, auth: true, timeoutMs: SLOW_REQUEST_TIMEOUT_MS } as const;
  const auto = { path: autoCollectionPath(root), schema: autoCollectionDtoSchema, auth: true } as const;
  return {
    list: () => client.request({ method: 'GET', path: root, schema: collectionListDtoSchema, auth: true }),
    request: (body) => client.request({ method: 'POST', path: root, body, ...view }),
    detail: (input) =>
      client.request({ method: 'GET', path: collectionPath(root, input), schema: schemas.detail, auth: true }),
    changeDeadline: ({ id, deadline }) =>
      client.request({ method: 'PUT', path: `${collectionPath(root, { id })}/deadline`, body: { deadline }, ...view }),
    recall: (input) => client.request({ method: 'POST', path: `${collectionPath(root, input)}/recall`, ...view }),
    ledger: ({ id, kind }) =>
      client.request({
        method: 'GET',
        path: `${collectionPath(root, { id })}/ledger/${kind}`,
        schema: collectionLedgerDtoSchema,
        auth: true,
      }),
    auto: () => client.request({ method: 'GET', ...auto }),
    saveAuto: (body) => client.request({ method: 'PUT', body, ...auto }),
  };
}
