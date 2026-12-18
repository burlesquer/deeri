import type { AssetDto, AssetScope } from '@deeri/shared';

/** 자산 목록의 줄 문구. (순수 계산) */
export const NO_ASSET_CODE = '자산코드 없음';
export const REISSUE_LABEL = '재발급 필요';
export const SHARED_LABEL = '공용';

const present = (parts: readonly (string | null)[]): readonly string[] =>
  parts.filter((part): part is string => part !== null && part !== '');

/** 이 자산의 대상: 사용자(owner)가 없으면 공용이다. */
export const scopeOf = (asset: Pick<AssetDto, 'ownerId'>): AssetScope => (asset.ownerId === null ? 'shared' : 'mine');

const isShared = (asset: Pick<AssetDto, 'ownerId'>): boolean => scopeOf(asset) === 'shared';

const titleOf = (asset: AssetDto): string => `${asset.category} · ${asset.assetCode || NO_ASSET_CODE}`;

/** 목록의 한 줄: 첫 줄(구분 · 자산코드)과 둘째 줄의 조각들 */
export interface ItemRow {
  id: string;
  title: string;
  meta: readonly string[];
}

/** 자산 한 줄: `구분 · 자산코드(없으면 "자산코드 없음")` / (공용 ·) 용도 · 비고 (· 재발급 필요 · S/N 시리얼번호) */
export const assetRow = (asset: AssetDto): ItemRow => ({
  id: asset.id,
  title: titleOf(asset),
  meta: present([
    isShared(asset) ? SHARED_LABEL : null,
    asset.purpose,
    asset.note,
    asset.reissue ? REISSUE_LABEL : null,
    asset.reissue && asset.serial ? `S/N ${asset.serial}` : null,
  ]),
});

/** "내 자산 4건 · 공용 2건". 공용이 없으면(팀원은 언제나) 앞부분만 적는다. */
export function mineTitle(assets: readonly AssetDto[]): string {
  const shared = assets.filter(isShared).length;
  const mine = `내 자산 ${assets.length - shared}건`;
  return shared > 0 ? `${mine} · ${SHARED_LABEL} ${shared}건` : mine;
}

/** 지난 취합의 목록 제목: "취합한 자산 2건 · 공용 1건". 저장된 목록이 없으면(null) 건수를 적지 않는다. */
export function pastTitle(assets: readonly AssetDto[] | null): string {
  if (assets === null) return '취합한 자산';
  const shared = assets.filter(isShared).length;
  const mine = `취합한 자산 ${assets.length - shared}건`;
  return shared > 0 ? `${mine} · ${SHARED_LABEL} ${shared}건` : mine;
}

/** "자산 6건 (공용 2건)". 공용 수는 전체에 포함된 수다. */
export const countText = (total: number, shared: number): string =>
  shared > 0 ? `자산 ${total}건 (${SHARED_LABEL} ${shared}건)` : `자산 ${total}건`;
