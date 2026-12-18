import type { AssetCollectionDto, AssetTeamMemberDto, CollectionDto, CollectionMemberDto } from '@deeri/shared';
import { memberLabel } from '../../../../common/team-info';
import { Notice } from '../../../shared/ui/Notice';
import { emptyViewText, signStateText } from '../collections/collection-text';
import { DeemedMark } from '../welfare/DeemedMark';
import { LoadGuard } from '../welfare/parts';
import { SignaturePad } from '../welfare/SignaturePad';
import { AssetSheet } from './AssetSheet';
import { useAssetsLoad } from './assets-context';
import { collectionName } from './format';
import { sheetAssets, sheetByline, type SheetBylineInput } from './sheet';
import { SheetViewer } from './SheetViewer';
import { memberStateText } from './team-status';

const ignore = (): void => undefined;

export interface MemberViewerProps {
  /** 취합 화면의 팀원 목록에서 누른 줄 */
  member: AssetTeamMemberDto;
  team: SheetBylineInput['team'];
  /** 가장 최근 취합. 없으면 null */
  collection: AssetCollectionDto | null;
  onClose: () => void;
}

/**
 * 팀원 한 명 보기 (자산 관리자): 그 사람의 자산 확인서. 보기만 한다.
 * 서명했으면 서명할 때의 목록 위에 서명을 얹고, 서명이 없으면 지금의 목록만 그린다(상태는 위 막대에 적는다).
 */
export function MemberViewer({ member, team, collection, onClose }: MemberViewerProps) {
  const { data, loading, error, reload } = useAssetsLoad(
    () => window.deeri.assets.member({ userId: member.userId }),
    member.userId,
  );

  const label = memberLabel(member);
  // 받은 뒤에는 서버가 방금 준 상태를 따른다(그사이 서명했거나 서명이 풀렸을 수 있다).
  const shown = data?.member ?? member;
  const state = memberStateText(shown);
  // 취합 뒤에 들어온 팀원(상태 없음)의 확인서에는 취합을 적지 않는다.
  const byline = sheetByline({ team, signer: shown, collection: shown.status === null ? null : collection });

  return (
    <SheetViewer
      label={`${label}님의 자산 확인서`}
      state={state && collection ? `${collectionName(collection)} · ${state}` : label}
      onClose={onClose}
    >
      <LoadGuard empty={data === null} loading={loading} error={error} onRetry={reload}>
        {data && (
          <AssetSheet byline={byline} assets={sheetAssets(data.signature, data.assets)}>
            {data.signature && (
              <SignaturePad strokes={data.signature.strokes} onChange={ignore} disabled label={`${label}님의 서명`} />
            )}
          </AssetSheet>
        )}
      </LoadGuard>
    </SheetViewer>
  );
}

export interface PastMemberViewerProps {
  collection: CollectionDto;
  member: Pick<CollectionMemberDto, 'userId' | 'nickname' | 'name' | 'status' | 'signedAt'>;
  team: SheetBylineInput['team'];
  onClose: () => void;
}

/** 목록을 저장하기 전의 오래된 취합 */
export const NO_LIST_NOTICE = '저장된 목록이 없습니다.';

/** 끝난 취합에서 그 사람의 자산 확인서. 그때의 목록 위에 그때의 서명을 얹는다. 자동 서명이면 그렇다고 적은 띠를 얹는다. */
export function PastMemberViewer({ collection, member, team, onClose }: PastMemberViewerProps) {
  const { id } = collection;
  const { data, loading, error, reload } = useAssetsLoad(
    () => window.deeri.assets.collectionMember({ id, userId: member.userId }),
    `${id}:${member.userId}`,
  );
  const label = memberLabel(member);
  const signature = data?.signature ?? null;
  const assets = signature ? signature.assets : (data?.deemedAssets ?? null);
  return (
    <SheetViewer
      label={`${label}님의 자산 확인서`}
      state={`${collectionName(collection)} · ${label} · ${signStateText(data?.member ?? member)}`}
      onClose={onClose}
    >
      <LoadGuard empty={data === null} loading={loading} error={error} onRetry={reload}>
        {assets && (
          <AssetSheet byline={sheetByline({ team, signer: member, collection })} assets={assets}>
            {signature && <SignaturePad strokes={signature.strokes} onChange={ignore} disabled label={`${label}님의 서명`} />}
            {data?.member.status === 'deemed' && <DeemedMark />}
          </AssetSheet>
        )}
        {data && !assets && <Notice>{emptyViewText(data.member.status, NO_LIST_NOTICE)}</Notice>}
      </LoadGuard>
    </SheetViewer>
  );
}
