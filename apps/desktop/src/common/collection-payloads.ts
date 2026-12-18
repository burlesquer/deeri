import {
  collectionDeadlineSchema,
  collectionLedgerKindSchema,
  type AutoCollectionDto,
  type AutoCollectionSettings,
  type CollectionDetailDto,
  type CollectionListDto,
} from '@deeri/shared';
import { z } from 'zod';
import type { Result } from './result';

/** 취합(주간보고서·자산·복후비가 같은 모양): 렌더러가 보내는 요청. (서버에는 id가 경로로 간다.) */
const referenceSchema = z.string().min(1).max(200);

/** 취합 하나를 가리킨다(보기, 회수). */
export const collectionRefSchema = z.object({ id: referenceSchema });
export type CollectionRefInput = z.infer<typeof collectionRefSchema>;

/** 서명 기한 바꾸기 */
export const collectionDeadlineInputSchema = collectionDeadlineSchema.extend({ id: referenceSchema });
export type CollectionDeadlineInput = z.infer<typeof collectionDeadlineInputSchema>;

/** 지난 취합의 한 사람 */
export const collectionMemberRefSchema = z.object({ id: referenceSchema, userId: referenceSchema });
export type CollectionMemberRefInput = z.infer<typeof collectionMemberRefSchema>;

/** 지난 취합의 엑셀 하나 */
export const collectionLedgerInputSchema = z.object({ id: referenceSchema, kind: collectionLedgerKindSchema });
export type CollectionLedgerInput = z.infer<typeof collectionLedgerInputSchema>;

/** 저장 창에서 취소하면 saved가 false다. */
export interface CollectionLedgerSaveResult {
  saved: boolean;
  fileName: string | null;
}

/** 관리자가 취합 하나하나를 다루는 요청. View: 요청·기한 변경·회수 뒤에 돌아오는 화면 자료 */
export interface CollectionAdminApi<RequestInput, View, Detail extends CollectionDetailDto = CollectionDetailDto> {
  /** 취합 목록. 최근 것부터 */
  collections(): Promise<Result<CollectionListDto>>;
  /** 고른 사람에게 취합을 요청한다. 진행 중인 취합이 있으면 그 id를 replaces로 보내야 한다. */
  requestCollection(input: RequestInput): Promise<Result<View>>;
  collection(input: CollectionRefInput): Promise<Result<Detail>>;
  /** 취합이 끝났을 때의 엑셀을 받아, 저장 창에서 고른 자리에 쓴다. */
  downloadCollectionLedger(input: CollectionLedgerInput): Promise<Result<CollectionLedgerSaveResult>>;
  changeCollectionDeadline(input: CollectionDeadlineInput): Promise<Result<View>>;
  recallCollection(input: CollectionRefInput): Promise<Result<View>>;
  /** 자동 취합 요청의 설정과 고를 수 있는 사람 */
  autoCollection(): Promise<Result<AutoCollectionDto>>;
  saveAutoCollection(input: AutoCollectionSettings): Promise<Result<AutoCollectionDto>>;
}
