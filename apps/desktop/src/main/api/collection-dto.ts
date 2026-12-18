import {
  AUTO_COLLECTION_CYCLES,
  characterSchema,
  collectionLedgerKindSchema,
  type AutoCollectionDto,
  type CollectionDetailDto,
  type CollectionLedgerDto,
  type CollectionListDto,
} from '@deeri/shared';
import { z } from 'zod';

/** 취합 응답 검증용 스키마. 모양은 @deeri/shared collection.ts의 DTO 인터페이스와 같아야 한다. */
const count = z.number().int().nonnegative();

export const collectionSignStatusSchema = z.enum(['pending', 'signed', 'deemed']);

export const collectionDtoSchema = z.object({
  id: z.string(),
  scope: z.string(),
  requestedAt: z.string(),
  deadline: z.string(),
  state: z.enum(['active', 'ended', 'recalled']),
  open: z.boolean(),
  total: count,
  signed: count,
});

export const collectionMemberDtoSchema = z.object({
  userId: z.string(),
  nickname: z.string(),
  name: z.string().nullable(),
  character: characterSchema,
  status: collectionSignStatusSchema,
  signedAt: z.string().nullable(),
  left: z.boolean(),
});

/** 지금 받을 수 있는 그때의 엑셀 */
export const collectionLedgersSchema = z.array(collectionLedgerKindSchema);

export const collectionLedgerDtoSchema: z.ZodType<CollectionLedgerDto> = z.object({ fileName: z.string(), base64: z.string().min(1) });

export const collectionListDtoSchema: z.ZodType<CollectionListDto> = z.object({ collections: z.array(collectionDtoSchema) });

export const collectionDetailDtoSchema: z.ZodType<CollectionDetailDto> = z.object({
  collection: collectionDtoSchema,
  members: z.array(collectionMemberDtoSchema),
  ledgers: collectionLedgersSchema,
});

/** 자동 취합 요청의 설정 */
export const autoCollectionDtoSchema: z.ZodType<AutoCollectionDto> = z.object({
  enabled: z.boolean(),
  cycle: z.enum(AUTO_COLLECTION_CYCLES),
  weekday: z.number().int(),
  monthDay: z.number().int(),
  date: z.string().nullable(),
  time: z.string(),
  deadlineDays: z.number().int(),
  deadlineTime: z.string(),
  userIds: z.array(z.string()).nullable(),
  nextAt: z.string().nullable(),
  people: z.array(
    z.object({ userId: z.string(), nickname: z.string(), name: z.string().nullable(), noCapture: z.boolean().optional() }),
  ),
});
