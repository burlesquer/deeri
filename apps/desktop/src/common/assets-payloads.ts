import { assetItemSchema, assetSignatureQuerySchema } from '@deeri/shared';
import { z } from 'zod';

/** 팀 자산: 렌더러가 보내는 요청 모양. (서버에는 id가 경로로, 나머지가 본문으로 간다.) */
const assetIdSchema = z.string().min(1).max(100);

/** 자산 한 건을 가리킨다(삭제). */
export const assetRefSchema = z.object({ id: assetIdSchema });
export type AssetRefInput = z.infer<typeof assetRefSchema>;

/** 자산 고치기: 어느 자산인지와 새 값 */
export const assetItemUpdateSchema = z.object({ id: assetIdSchema, item: assetItemSchema });
export type AssetItemUpdateInput = z.input<typeof assetItemUpdateSchema>;

/** 내 서명 보기. collectionId를 생략하면 가장 최근 취합 */
export const assetSignatureInputSchema = assetSignatureQuerySchema;
export type AssetSignatureInput = z.infer<typeof assetSignatureInputSchema>;

/** 관리대장 엑셀 저장 결과. 저장 창에서 취소하면 saved가 false다. 파일은 메인 프로세스만 쓴다. */
export interface AssetLedgerSaveResult {
  saved: boolean;
  /** 저장한 파일 이름(경로 없이). 취소했으면 null */
  fileName: string | null;
}
