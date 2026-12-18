import {
  characterSchema,
  type AssetCollectionDetailDto,
  type AssetCollectionMemberDto,
  type AssetLedgerDto,
  type AssetListDto,
  type AssetMemberDetailDto,
  type AssetMyCollectionsDto,
  type AssetMySheetDto,
  type AssetOptionsDto,
  type AssetOverviewDto,
  type AssetSignatureDto,
  type AssetTeamDto,
} from '@deeri/shared';
import { z } from 'zod';
import { collectionDtoSchema, collectionLedgersSchema, collectionMemberDtoSchema, collectionSignStatusSchema } from './collection-dto';

/** 팀 자산 응답 검증용 스키마. 모양은 @deeri/shared assets.ts의 DTO 인터페이스와 같아야 한다. */
const confirmStatusSchema = z.enum(['pending', 'confirmed', 'deemed']);
const count = z.number().int().nonnegative();

export const assetOptionsDtoSchema: z.ZodType<AssetOptionsDto> = z.object({
  categories: z.array(z.string()),
  purposes: z.array(z.string()),
});

const assetDtoSchema = z.object({
  id: z.string(),
  ownerId: z.string().nullable(),
  ownerLabel: z.string(),
  category: z.string(),
  assetCode: z.string(),
  purpose: z.string(),
  note: z.string(),
  reissue: z.boolean(),
  serial: z.string(),
  request: z.string(),
});

export const assetListDtoSchema: z.ZodType<AssetListDto> = z.object({ assets: z.array(assetDtoSchema) });

const collectionSchema = collectionDtoSchema.extend({ active: z.boolean() });

export const assetOverviewDtoSchema: z.ZodType<AssetOverviewDto> = z.object({
  isManager: z.boolean(),
  managerNickname: z.string(),
  collection: collectionSchema.nullable(),
  myStatus: confirmStatusSchema.nullable(),
  confirmedAt: z.string().nullable(),
  askedAgain: z.boolean(),
  badge: z.boolean(),
});

const teamMemberSchema = z.object({
  userId: z.string(),
  nickname: z.string(),
  name: z.string().nullable(),
  character: characterSchema,
  status: confirmStatusSchema.nullable(),
  confirmedAt: z.string().nullable(),
  askedAgain: z.boolean(),
  listChanged: z.boolean(),
  assetCount: count,
  sharedCount: count,
});

export const assetTeamDtoSchema: z.ZodType<AssetTeamDto> = z.object({
  collection: collectionSchema.nullable(),
  members: z.array(teamMemberSchema),
  canSend: z.boolean(),
  ledgerReady: z.boolean(),
  counts: z.object({ assets: count, reissues: count }),
});

const ratio = z.number().min(0).max(1);

/** 서명과 그때의 목록. 획은 그리기 전에 좌표가 0~1 안인지 확인한다. */
export const assetSignatureDtoSchema: z.ZodType<AssetSignatureDto> = z.object({
  userId: z.string(),
  signedAt: z.string(),
  strokes: z.array(z.array(z.object({ x: ratio, y: ratio }))),
  assets: z.array(assetDtoSchema).nullable(),
});

/** 내가 대상이었던 취합들 */
export const assetMyCollectionsDtoSchema: z.ZodType<AssetMyCollectionsDto> = z.object({
  collections: z.array(
    collectionDtoSchema.extend({ status: collectionSignStatusSchema, signedAt: z.string().nullable() }),
  ),
});

/** 끝난 취합에 남은 내 목록과 서명 */
export const assetMySheetDtoSchema: z.ZodType<AssetMySheetDto> = z.object({
  signature: assetSignatureDtoSchema.nullable(),
  assets: z.array(assetDtoSchema).nullable(),
});

export const assetCollectionDetailDtoSchema: z.ZodType<AssetCollectionDetailDto> = z.object({
  collection: collectionDtoSchema,
  members: z.array(collectionMemberDtoSchema.extend({ assetCount: count.nullable(), sharedCount: count.nullable() })),
  ledgers: collectionLedgersSchema,
});

/** 지난 취합에서 한 사람이 서명한 확인서 */
export const assetCollectionMemberDtoSchema: z.ZodType<AssetCollectionMemberDto> = z.object({
  collection: collectionDtoSchema,
  member: collectionMemberDtoSchema,
  signature: assetSignatureDtoSchema.nullable(),
  deemedAssets: z.array(assetDtoSchema).nullable(),
});

export const assetMemberDetailDtoSchema: z.ZodType<AssetMemberDetailDto> = z.object({
  member: teamMemberSchema,
  assets: z.array(assetDtoSchema),
  signature: assetSignatureDtoSchema.nullable(),
});

export const assetLedgerDtoSchema: z.ZodType<AssetLedgerDto> = z.object({
  fileName: z.string(),
  base64: z.string().min(1),
});
