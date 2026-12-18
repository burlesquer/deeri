import type { AssetCollectionDto, AssetConfirmStatus, AssetDto, AssetSignatureDto, CollectionSignStatus } from '@deeri/shared';
import { isActive, memberOf, toCollectionDto, type CollectionBook, type CollectionView } from '../collections/book.js';
import type { CollectionRepository } from '../collections/repository.js';

/** 자산 취합은 주나 달로 나뉘지 않는다. */
export const ASSET_SCOPE = '';

const CONFIRM_STATUS: Record<CollectionSignStatus, AssetConfirmStatus> = {
  pending: 'pending',
  signed: 'confirmed',
  deemed: 'deemed',
};

export interface Confirmation {
  status: AssetConfirmStatus | null;
  confirmedAt: string | null;
  askedAgain: boolean;
}

const iso = (epochMs: number): string => new Date(epochMs).toISOString();

export const toAssetCollectionDto = (view: CollectionView | null): AssetCollectionDto | null =>
  view && { ...toCollectionDto(view), active: isActive(view) };

/** 그 취합에서 한 사람의 상태와 서명한 때. 대상이 아니면 둘 다 null */
export function confirmationOf(view: CollectionView | null, userId: string): Confirmation {
  const member = memberOf(view, userId);
  if (!member) return { status: null, confirmedAt: null, askedAgain: false };
  return {
    status: CONFIRM_STATUS[member.status],
    confirmedAt: member.signedAt === null ? null : iso(member.signedAt),
    askedAgain: member.askedAgain,
  };
}

/** 서명할 때의 목록을 서명과 함께 남긴다. 목록을 떠 두기 전에 한 서명은 null이다. */
export const writeSignedList = (assets: readonly AssetDto[]): string => JSON.stringify(assets);
const readSignedList = (content: string | null): AssetDto[] | null =>
  content === null ? null : (JSON.parse(content) as AssetDto[]);

/** 사용자 이름(ownerLabel)은 닉네임을 바꾸면 달라지므로 견주지 않는다. */
const contentOf = (assets: readonly AssetDto[]): string =>
  JSON.stringify(
    assets.map(({ id, category, assetCode, purpose, note, reissue, serial, request }) => [
      id,
      category,
      assetCode,
      purpose,
      note,
      reissue,
      serial,
      request,
    ]),
  );

/** 서명할 때의 목록이 지금 목록과 다른지 */
export const isListChanged = (signed: readonly AssetDto[], current: readonly AssetDto[]): boolean =>
  contentOf(signed) !== contentOf(current);

/** 팀의 자산 취합 */
export interface AssetCollectionState {
  /** 회수되지 않은 가장 최근 취합 */
  current(teamId: string): CollectionView | null;
  /** 그 취합에 한 서명과 그때의 목록. 서명하지 않았으면 null */
  signatureOf(view: CollectionView | null, userId: string): AssetSignatureDto | null;
  /**
   * 기한 전인 취합에서 서명한 사람의 목록이 달라졌을 때 부른다: 그 사람의 서명을 푼다(모두 서명했어도).
   * 기한이 지났거나, 대상이 아니거나, 아직 서명하지 않았으면 아무것도 바꾸지 않는다.
   */
  listChanged(teamId: string, userId: string): void;
}

export function createAssetCollectionState(
  book: Pick<CollectionBook, 'current'>,
  collections: Pick<CollectionRepository, 'signature' | 'unsign'>,
): AssetCollectionState {
  const current = (teamId: string): CollectionView | null => book.current(teamId, ASSET_SCOPE);

  return {
    current,

    signatureOf(view, userId) {
      const signature = view && collections.signature(view.record, userId);
      if (!signature?.strokes) return null;
      return {
        userId,
        signedAt: iso(signature.signedAt),
        strokes: signature.strokes,
        assets: readSignedList(signature.content),
      };
    },

    listChanged(teamId, userId) {
      const view = current(teamId);
      if (view?.open && memberOf(view, userId)?.status === 'signed') collections.unsign(view.record, userId);
    },
  };
}
