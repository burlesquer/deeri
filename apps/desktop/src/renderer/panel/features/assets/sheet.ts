import type { AssetDto, AssetSignatureDto } from '@deeri/shared';
import { memberLabel } from '../../../../common/team-info';
import { NO_ASSET_CODE, REISSUE_LABEL, scopeOf, SHARED_LABEL } from './asset-rows';
import { collectionName, kstMonthDay } from './format';

/**
 * 자산 확인서: 서명할 때의 목록을 종이처럼 그린 것. (순수 계산)
 * 서명 면이 이 종이 전체를 덮고 획은 종이에 대한 비율로 저장되므로, 서명할 때와 볼 때 같은 글이 같은 순서로 나와야 한다.
 */
export const SHEET_TITLE = '자산 확인서';

export interface SheetBylineInput {
  /** 팀. 알 수 없으면 null */
  team: { department: string; name: string } | null;
  /** 서명하는(서명한) 사람 */
  signer: { nickname: string; name: string | null };
  /** 가장 최근 취합. 없으면 null */
  collection: { requestedAt: string } | null;
}

/** 제목 아래 한 줄: "부서명 팀명 · 닉네임 (이름) · 12월 9일 취합". 없는 마디는 뺀다. */
export function sheetByline({ team, signer, collection }: SheetBylineInput): string {
  const teamName = team ? [team.department.trim(), team.name.trim()].filter(Boolean).join(' ') : '';
  return [teamName, memberLabel(signer), collection ? collectionName(collection) : '']
    .filter((part) => part !== '')
    .join(' · ');
}

/** 확인서의 좁은 한 줄: 구분 | 자산코드 | (공용 ·) 용도 또는 "재발급 필요" */
export interface SheetRow {
  key: string;
  category: string;
  code: string;
  detail: string;
}

export const sheetRows = (assets: readonly AssetDto[]): readonly SheetRow[] =>
  assets.map((asset) => ({
    key: asset.id,
    category: asset.category,
    code: asset.assetCode || NO_ASSET_CODE,
    detail: [scopeOf(asset) === 'shared' ? SHARED_LABEL : '', asset.reissue ? REISSUE_LABEL : asset.purpose]
      .filter((part) => part !== '')
      .join(' · '),
  }));

/** 목록 아래의 맺음말 */
export const sheetClosing = (count: number): string =>
  count > 0 ? `위 ${count}건이 지금 제가 쓰는 자산과 같음을 확인합니다.` : '지금 제가 쓰는 자산이 없음을 확인합니다.';

/** 서명과 함께 보내는 것: 확인서에 그린 줄의 자산 id (그린 순서대로). 서버가 자기 목록과 같은지 본다. */
export const sheetAssetIds = (assets: readonly Pick<AssetDto, 'id'>[]): string[] => assets.map((asset) => asset.id);

/**
 * 확인서에 그릴 목록: 서명할 때 떠 둔 목록(빈 목록에 서명했으면 빈 확인서).
 * 예전 서명이라 떠 둔 것이 없거나(null) 서명이 없으면 지금의 목록
 */
export const sheetAssets = (
  signature: Pick<AssetSignatureDto, 'assets'> | null,
  current: readonly AssetDto[],
): readonly AssetDto[] => signature?.assets ?? current;

/** "서명 완료 12월 9일" */
export const signedStateText = (signedAt: string | null): string => `서명 완료 ${kstMonthDay(signedAt)}`;
