import { z } from 'zod';
import type { Character } from './character.js';
import { COLLECTION_LIMITS, type CollectionDto, type CollectionLedgerKind, type CollectionMemberDto, type CollectionSignStatus } from './collection.js';
import { WELFARE_LIMITS, type WelfareSlackDto } from './welfare.js';

/**
 * 팀 자산 계약 (가벼운 안). 팀이 있어야 쓸 수 있다(없으면 NOT_IN_TEAM). 모든 요청은 Bearer.
 *
 * 역할: 팀마다 자산 관리자가 정확히 한 명 있다(teams.asset_manager_user_id). 규칙은 복후비 관리자와 같다:
 * 팀을 만든 사람이 처음 맡고, 팀 관리자가 POST /teams/mine/asset-manager 로 팀원(자신 포함)에게 지정하며,
 * 맡은 사람이 팀을 나가면 팀 관리자(관리자가 나가면 넘겨받는 사람)에게 간다. 팀 관리자 양도로는 바뀌지 않는다.
 *
 * 자산: 한 종류뿐이다. 재발급이 필요한 자산은 따로 적지 않고 자산에 reissue 표시를 한다.
 * - 사용자(owner)가 팀원이면 그 사람의 자산, owner가 없으면 "공용"이다.
 * - 팀원은 자기 자산만 보고 고친다. 공용은 볼 수 없다.
 * - 자산 관리자는 공용도 적는다. 공용은 따로 된 자리 없이 자산 관리자의 "내 자산" 목록에 같이 나온다.
 *   자산 관리자가 바뀌면 공용은 새 자산 관리자의 목록에 나온다. 다른 팀원의 자산은 보기만 한다.
 * - 잠금은 없다. 언제든 고칠 수 있다.
 *
 * 취합: 자산 관리자가 취합을 요청하면(슬랙 DM + 메뉴 느낌표) 그때의 팀원 모두가 서명해 확인한다.
 * 요청·기한 변경·회수의 공통 규칙은 collection.ts에 있다(scope는 빈 문자열). 자산에만 있는 규칙:
 * - 기한을 정하지 않으면 요청한 때 + COLLECTION_LIMITS.defaultWindowHours.
 * - 기한 전에 자산 관리자가 바뀌면 공용이 옮겨 가므로 새 관리자와 이전 관리자 모두 확인이 풀린다.
 * - 기한 전에 확인한 사람이 자기 목록(자산 관리자는 공용 포함)을 추가·수정·삭제하면, 모두 서명한 뒤라도 그 사람의 확인이 풀리고
 *   (pending, 서명 삭제) 다시 서명해야 한다.
 * - 기한이 지나도 목록은 고칠 수 있다(자산은 하나의 목록을 계속 쓴다). 서명은 그대로 두고 관리자에게 listChanged로 알린다.
 * - 기한이 지나도록 확인하지 않은 사람은 확인한 것으로 본다(deemed, 서명 없음).
 * - 지난 취합의 서명과 그때의 목록은 남는다. 팀을 나간 사람의 것도 남는다.
 * - 서명은 "자산 확인서"(그때의 내 목록을 종이처럼 그린 것) 위에 직접 그린다. 서버는 서명과 함께 그때의 목록을
 *   그대로 떠서 보관한다(AssetSignatureDto.assets). 취합이 끝난 뒤 자산을 고쳐도 서명한 확인서는 바뀌지 않는다.
 * - 화면과 슬랙 DM에서는 이 일을 "서명"이라고 부른다(복후비 캡처 서명과 같은 말). 기한이 지난 상태(deemed)의
 *   이름은 "자동 서명"이다. API와 타입의 이름(confirm, confirmed)은 그대로 둔다.
 *
 * 엔드포인트 -> 응답 data
 * GET    /assets/overview                 -> AssetOverviewDto
 * GET    /assets/options                  -> AssetOptionsDto
 * PUT    /assets/options                  -> AssetOptionsDto        (자산 관리자만)
 * GET    /assets/mine                     -> AssetListDto           (자산 관리자는 공용도 같이)
 * POST   /assets/items                    -> AssetListDto           (/assets/mine 과 같은 목록)
 * PUT    /assets/items/:id                -> AssetListDto
 * DELETE /assets/items/:id                -> AssetListDto
 * POST   /assets/confirm                  -> AssetOverviewDto       (서명해 확인; 진행 중이 아니거나 내가 pending이 아니면 ASSET_SUBMIT_CLOSED,
 *                                                                화면에 본 목록이 서버의 목록과 다르면 ASSET_LIST_CHANGED 409)
 * GET    /assets/signature?collectionId=  -> AssetSignatureDto      (내가 한 서명, 생략하면 가장 최근 취합; 서명하지 않았으면 ASSET_NOT_FOUND)
 * GET    /assets/collections              -> AssetMyCollectionsDto  (내가 대상이었던 취합)
 * GET    /assets/collections/:id          -> AssetMySheetDto        (그 취합에 남은 내 목록. 내가 대상이 아니었으면 ASSET_NOT_FOUND)
 * GET    /assets/admin/team               -> AssetTeamDto           (자산 관리자만, 이하 /assets/admin/* 모두)
 * GET    /assets/admin/member?userId=     -> AssetMemberDetailDto   (같은 팀 팀원이 아니면 ASSET_NOT_FOUND)
 * GET    /assets/admin/collections        -> CollectionListDto
 * POST   /assets/admin/collections        -> AssetTeamDto           (취합 요청)
 * PUT    /assets/admin/collections/:id/deadline -> AssetTeamDto
 * POST   /assets/admin/collections/:id/recall   -> AssetTeamDto
 * GET    /assets/admin/collections/:id    -> AssetCollectionDetailDto
 * GET    /assets/admin/collections/:id/members/:userId -> AssetCollectionMemberDto
 * GET    /assets/admin/collections/:id/ledger/main -> CollectionLedgerDto (취합이 끝났을 때의 목록)
 * POST   /assets/admin/collection         -> AssetTeamDto           (0.1.21까지의 앱이 쓰는 요청. 진행 중이면 ASSET_COLLECTION_ACTIVE)
 * GET    /assets/admin/ledger             -> AssetLedgerDto         (지금 목록. 취합이 끝나지 않았으면 ASSET_LEDGER_NOT_READY 409)
 * GET    /assets/admin/slack              -> WelfareSlackDto 모양   (복후비 토큰과 별개로 저장한다)
 * PUT    /assets/admin/slack              -> AssetSlackDto          (실패하면 WELFARE_SLACK_TOKEN_INVALID)
 * DELETE /assets/admin/slack              -> AssetSlackDto
 */

export const ASSET_LIMITS = {
  /** 구분·용도 목록 한 종류의 항목 수 / 항목 이름 길이 */
  optionsMax: 30,
  optionLabelMax: 20,
  assetCodeMax: 30,
  noteMax: 100,
  reissueRequestMax: 100,
  serialMax: 60,
  /** 한 사람(또는 공용)이 적을 수 있는 자산 수 */
  itemsPerOwnerMax: 200,
  /** 기한을 정하지 않고 요청했을 때 확인(서명)할 수 있는 시간 */
  submitWindowHours: COLLECTION_LIMITS.defaultWindowHours,
} as const;

/** 팀이 처음 쓸 때의 드롭다운 목록 */
export const ASSET_DEFAULT_CATEGORIES = ['노트북', '모니터', '서버', 'GPU 서버'] as const;
export const ASSET_DEFAULT_PURPOSES = ['사무용'] as const;

const optionLabelSchema = z
  .string()
  .trim()
  .min(1, '항목 이름을 입력해 주세요.')
  .max(ASSET_LIMITS.optionLabelMax, `항목 이름은 ${ASSET_LIMITS.optionLabelMax}자 이하여야 합니다.`);

const optionListSchema = z
  .array(optionLabelSchema)
  .min(1, '항목이 하나는 있어야 합니다.')
  .max(ASSET_LIMITS.optionsMax, `항목은 ${ASSET_LIMITS.optionsMax}개까지 둘 수 있습니다.`)
  .refine((labels) => new Set(labels).size === labels.length, '같은 이름의 항목이 있습니다.');

/** 드롭다운 목록 고치기 (자산 관리자만). 목록 전체를 보낸 순서대로 바꾼다. 이미 적힌 자산의 값은 그대로 남는다. */
export const assetOptionsSchema = z.object({ categories: optionListSchema, purposes: optionListSchema });
export type AssetOptionsRequest = z.infer<typeof assetOptionsSchema>;

/** mine: 내 자산 / shared: 공용(자산 관리자만 쓸 수 있다, 아니면 FORBIDDEN) */
export const assetScopeSchema = z.enum(['mine', 'shared']);
export type AssetScope = z.infer<typeof assetScopeSchema>;

const assetCodeSchema = z.string().trim().max(ASSET_LIMITS.assetCodeMax, `자산코드는 ${ASSET_LIMITS.assetCodeMax}자 이하여야 합니다.`);

/**
 * 자산 한 건. 구분과 용도는 그 팀의 드롭다운 목록에 있는 값이어야 한다(없으면 VALIDATION).
 * 고칠 때는 scope를 바꿀 수 없다(보낸 scope와 원래 자산의 scope가 다르면 ASSET_NOT_FOUND).
 * reissue(자산코드 재발급 필요)가 켜져 있으면 자산코드를 비워도 되고 시리얼번호·재발급 요청을 적을 수 있다.
 * 꺼져 있으면 자산코드가 필수이고, serial·request는 서버가 빈 문자열로 저장한다.
 */
export const assetItemSchema = z
  .object({
    scope: assetScopeSchema,
    category: optionLabelSchema,
    assetCode: assetCodeSchema.default(''),
    purpose: optionLabelSchema,
    note: z.string().trim().max(ASSET_LIMITS.noteMax, `비고는 ${ASSET_LIMITS.noteMax}자 이하여야 합니다.`).default(''),
    reissue: z.boolean().default(false),
    serial: z.string().trim().max(ASSET_LIMITS.serialMax, `시리얼번호는 ${ASSET_LIMITS.serialMax}자 이하여야 합니다.`).default(''),
    request: z.string().trim().max(ASSET_LIMITS.reissueRequestMax, `재발급 요청은 ${ASSET_LIMITS.reissueRequestMax}자 이하여야 합니다.`).default(''),
  })
  .refine((item) => item.reissue || item.assetCode.length > 0, { path: ['assetCode'], message: '자산코드를 입력해 주세요.' });
export type AssetItemRequest = z.infer<typeof assetItemSchema>;

/** 서명 한 획. 점은 서명 면에 대한 비율 좌표(0~1). 복후비 캡처 서명과 같은 모양이며 획 그대로 저장한다. */
const assetSignaturePointSchema = z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) });
export const assetConfirmSchema = z.object({
  strokes: z
    .array(z.array(assetSignaturePointSchema).min(1).max(WELFARE_LIMITS.signaturePointsMax))
    .min(1, '서명을 그려 주세요.')
    .max(WELFARE_LIMITS.signatureStrokesMax),
  /** 서명한 확인서에 그려져 있던 자산의 id (그려진 순서대로). 서버의 지금 목록과 다르면 받지 않는다(ASSET_LIST_CHANGED). */
  assetIds: z.array(z.string().min(1)).max(ASSET_LIMITS.itemsPerOwnerMax * 2),
});
export type AssetConfirmRequest = z.infer<typeof assetConfirmSchema>;
export type AssetSignaturePoint = z.infer<typeof assetSignaturePointSchema>;

/** 자산 관리자 지정 (팀 관리자만). userId는 같은 팀의 팀원(관리자 자신도 가능). */
export const assetManagerAssignSchema = z.object({ userId: z.string().min(1) });
export type AssetManagerAssignRequest = z.infer<typeof assetManagerAssignSchema>;

/** 팀원 한 명 보기의 대상 */
export const assetMemberSchema = z.object({ userId: z.string().min(1) });
export type AssetMemberRequest = z.infer<typeof assetMemberSchema>;

export const assetSignatureQuerySchema = z.object({ collectionId: z.string().min(1).optional() });

// ---------- 응답 ----------

export interface AssetOptionsDto {
  categories: string[];
  purposes: string[];
}

export interface AssetDto {
  id: string;
  /** 사용자. 공용이면 null */
  ownerId: string | null;
  /** 화면에 보일 사용자 이름: `닉네임 (이름)` 또는 닉네임, 공용이면 '공용' */
  ownerLabel: string;
  category: string;
  /** reissue이면 빈 문자열일 수 있다 */
  assetCode: string;
  purpose: string;
  note: string;
  /** 자산코드 재발급이 필요한지 */
  reissue: boolean;
  serial: string;
  request: string;
}

/** 자산 목록. 적은 순서(오래된 것 먼저). 자산 관리자의 목록에는 본인 것 다음에 공용이 온다. */
export interface AssetListDto {
  assets: AssetDto[];
}

/** 취합에서 한 사람의 상태. pending: 확인 전(기한 안) / confirmed: 서명해 확인함 / deemed: 기한이 지나 확인한 것으로 봄 */
export type AssetConfirmStatus = 'pending' | 'confirmed' | 'deemed';

export interface AssetCollectionDto extends CollectionDto {
  /** 진행 중인지: state가 'active' */
  active: boolean;
}

/** 내가 대상이었던 취합 하나 */
export interface AssetMyCollectionDto extends CollectionDto {
  status: CollectionSignStatus;
  signedAt: string | null;
}

/** 최근 것부터. 회수된 것은 없다 */
export interface AssetMyCollectionsDto {
  collections: AssetMyCollectionDto[];
}

export interface AssetOverviewDto {
  isManager: boolean;
  /** 자산 관리자의 닉네임 (취합 안내에 쓴다) */
  managerNickname: string;
  /** 회수되지 않은 가장 최근 취합. 한 번도 없었으면 null */
  collection: AssetCollectionDto | null;
  /** 그 취합에서 내 상태. 취합이 없거나 내가 대상이 아니면(그 뒤에 들어온 팀원) null */
  myStatus: AssetConfirmStatus | null;
  /** 내가 확인한 때 (confirmed일 때만) */
  confirmedAt: string | null;
  /** 다시 서명해 달라는 요청을 받고 아직 서명하지 않았다(pending일 때만 참) */
  askedAgain: boolean;
  /** 메뉴의 느낌표: 취합이 진행 중이고 내가 pending이다 */
  badge: boolean;
}

export interface AssetTeamMemberDto {
  userId: string;
  nickname: string;
  /** 이름(실명). 없으면 null */
  name: string | null;
  character: Character;
  /** 가장 최근 취합에서의 상태. 취합이 없거나 대상이 아니면 null */
  status: AssetConfirmStatus | null;
  confirmedAt: string | null;
  /** 다시 서명해 달라는 요청을 받고 아직 서명하지 않았다(pending일 때만 참) */
  askedAgain: boolean;
  /** 서명한 뒤에 목록이 바뀌었다: 엑셀의 내용이 서명한 확인서와 다를 수 있다 */
  listChanged: boolean;
  /** 이 사람의 자산 수 (자산 관리자는 공용 포함) / 그중 공용 수 (자산 관리자가 아니면 0) */
  assetCount: number;
  sharedCount: number;
}

/** 팀 전체 (자산 관리자). 취합 상태, 팀원별 건수, 보내기·내려받기 가능 여부를 한 번에 준다. */
export interface AssetTeamDto {
  collection: AssetCollectionDto | null;
  /** 지금의 팀원 모두 (자산 관리자 먼저, 그다음 가입 순) */
  members: AssetTeamMemberDto[];
  /** 진행 중인 취합이 없다. 0.1.21까지의 앱이 「알림 보내기」를 막는 데 쓴다 */
  canSend: boolean;
  /** 관리대장을 내려받을 수 있는지. 가장 최근 취합이 끝났다(모두 서명했거나 기한이 지났다) */
  ledgerReady: boolean;
  /** 관리대장에 들어갈 건수: 전체 자산 / 그중 재발급 필요 */
  counts: { assets: number; reissues: number };
}

export interface AssetSignatureDto {
  userId: string;
  signedAt: string;
  /** 점은 확인서 면에 대한 비율 좌표(0~1) */
  strokes: AssetSignaturePoint[][];
  /**
   * 서명할 때의 목록 그대로(확인서에 그려진 순서). 자산 없이 서명했으면 빈 배열,
   * 예전 서명이라 떠 둔 것이 없으면 null(이때만 지금 목록으로 대신 그린다).
   * 지금 자산 관리자가 아닌 사람에게는 공용(ownerId null) 줄을 빼고 준다.
   */
  assets: AssetDto[] | null;
}

/** 끝난 취합에 남은 내 것 */
export interface AssetMySheetDto {
  /** 자동 서명이면 null */
  signature: AssetSignatureDto | null;
  /** 서명할 때(자동 서명이면 마감 때)의 목록. 저장된 것이 없으면 null. 지금 자산 관리자가 아니면 공용은 빼고 준다 */
  assets: AssetDto[] | null;
}

/** 팀원 한 명의 자산과 서명 (자산 관리자가 줄을 눌러 본다). 서명은 confirmed일 때만 있다. */
export interface AssetMemberDetailDto {
  member: AssetTeamMemberDto;
  assets: AssetDto[];
  signature: AssetSignatureDto | null;
}

/** 지난 취합의 한 사람. 건수는 서명할 때의 목록에서 센 것이고, 서명하지 않았으면 null */
export interface AssetCollectionMemberSummaryDto extends CollectionMemberDto {
  assetCount: number | null;
  sharedCount: number | null;
}

export interface AssetCollectionDetailDto {
  collection: CollectionDto;
  members: AssetCollectionMemberSummaryDto[];
  ledgers: CollectionLedgerKind[];
}

/** 지난 취합에서 한 사람이 서명한 확인서. 서명하지 않았으면 signature가 null */
export interface AssetCollectionMemberDto {
  collection: CollectionDto;
  member: CollectionMemberDto;
  signature: AssetSignatureDto | null;
  /** 자동 서명된 사람의, 취합이 끝났을 때의 목록. 자동 서명이 아니거나 남아 있지 않으면 null */
  deemedAssets: AssetDto[] | null;
}

/**
 * 자산 취합 관리대장 엑셀. 파일 이름은 `{부서명}_{팀명}_자산 취합 관리대장.xlsx` (부서명이 비어 있으면 그 마디는 뺀다).
 * 시트 1 "자산취합": 구분 | 자산코드 | 부서 | 사용자 | 담당자 | 용도 | 비고  (H1에 안내 문구). 모든 자산(재발급 필요 포함)
 * 시트 2 "자산코드 재발급필요": 구분 | 자산코드 | 부서 | 사용자 | 재발급 요청 | 시리얼번호  (G1, G2에 안내 문구). reissue인 자산만
 * 부서는 `부서명 팀명`, 사용자는 실명(없으면 닉네임) 또는 '공용', 담당자는 자산 관리자의 실명(없으면 닉네임).
 */
export interface AssetLedgerDto {
  fileName: string;
  base64: string;
}

/** 취합 알림을 보내는 봇. 모양은 복후비와 같고 저장은 따로 한다. 토큰이 없으면 기본 봇(TMT 봇). */
export type AssetSlackDto = WelfareSlackDto;
