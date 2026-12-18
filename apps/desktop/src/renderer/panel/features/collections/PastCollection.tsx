import type { CollectionDetailDto } from '@deeri/shared';
import { useState, type ReactNode } from 'react';
import type { CollectionRefInput } from '../../../../common/collection-payloads';
import type { Result } from '../../../../common/result';
import type { LoadState } from '../../../shared/hooks/useLoad';
import { LoadGuard } from '../welfare/parts';
import { collectionMemberMeta, signMark } from './collection-text';
import { PastCard, type PastLedgers } from './PastCard';
import { SignRows } from './SignRows';

const MEMBER_ROWS = 6;

/** 그 기능의 불러오기(useWeeklyLoad 등). 권한이 없으면 알맞은 화면으로 돌려보낸다. */
export type FeatureLoad = <T>(fetcher: () => Promise<Result<T>>, key?: string) => LoadState<T>;

type Member<Detail extends CollectionDetailDto> = Detail['members'][number];

export interface PastCollectionSource<Detail extends CollectionDetailDto = CollectionDetailDto> {
  useFeatureLoad: FeatureLoad;
  load: (input: CollectionRefInput) => Promise<Result<Detail>>;
  ledgers: PastLedgers;
  /** 팀원 줄 앞에 적는 건수. 없는 기능은 생략 */
  countText?: (member: Member<Detail>) => string | null;
  /** 팀원을 누르면 여는 그때의 서명. canOpen: 열 것이 있는 사람만 누를 수 있게 한다(기본은 모두) */
  viewer: {
    label: string;
    canOpen?: (member: Member<Detail>) => boolean;
    render: (detail: Detail, member: Member<Detail>, onClose: () => void) => ReactNode;
  };
}

export interface PastCollectionProps<Detail extends CollectionDetailDto> {
  id: string;
  userId: string;
  source: PastCollectionSource<Detail>;
}

/** 지난 취합 하나: 그때의 대상과 서명, 그때의 엑셀. 고칠 수는 없다. */
export function PastCollection<Detail extends CollectionDetailDto>({ id, userId, source }: PastCollectionProps<Detail>) {
  const { useFeatureLoad, load, ledgers, countText, viewer } = source;
  const { data, loading, error, reload } = useFeatureLoad(() => load({ id }), id);
  const [opened, setOpened] = useState<string | null>(null);
  const members: readonly Member<Detail>[] = data?.members ?? [];
  const member = members.find((candidate) => candidate.userId === opened);
  const recalled = data?.collection.state === 'recalled';

  return (
    <LoadGuard empty={data === null} loading={loading} error={error} onRetry={reload}>
      {data && (
        <>
          <PastCard detail={data} ledgers={ledgers} onStale={reload} />
          <SignRows
            title={`팀원 ${members.length}명`}
            pageRows={MEMBER_ROWS}
            userId={userId}
            rows={members.map((item) => ({
              ...item,
              meta: collectionMemberMeta(item, data.collection, countText?.(item) ?? null),
              mark: recalled ? null : signMark(item.status),
              openable: viewer.canOpen?.(item) ?? true,
            }))}
            open={!recalled ? { label: viewer.label, onOpen: setOpened } : undefined}
          />
          {member && viewer.render(data, member, () => setOpened(null))}
        </>
      )}
    </LoadGuard>
  );
}
