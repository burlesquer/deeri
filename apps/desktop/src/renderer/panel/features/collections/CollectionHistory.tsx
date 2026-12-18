import type { CollectionDetailDto, CollectionDto, CollectionListDto } from '@deeri/shared';
import { useState, type CSSProperties } from 'react';
import type { Result } from '../../../../common/result';
import { paginate } from '../../../shared/paginate';
import { FormTitle } from '../../../shared/ui/FormTitle';
import { ListHead } from '../../../shared/ui/ListHead';
import { Pager } from '../../../shared/ui/Pager';
import { usePanelTitle } from '../../panel-title';
import { LoadGuard } from '../welfare/parts';
import { collectionTitle, listRow, stateLabel } from './collection-text';
import { PastCollection, type PastCollectionSource } from './PastCollection';
import '../team/team.css';
import './collections.css';

const LIST_ROWS = 5;

export interface CollectionHistoryProps<Detail extends CollectionDetailDto> {
  /** 제목 띠에 적는 이름 (예: 주간보고서 · 취합 목록) */
  title: string;
  /** 목록 아래 한 줄 */
  hint: string;
  userId: string;
  list: () => Promise<Result<CollectionListDto>>;
  /** 어느 주·달의 취합인지. 나누지 않는 기능(자산)은 null */
  scopeText: (collection: CollectionDto) => string | null;
  source: PastCollectionSource<Detail>;
  onBack: () => void;
}

function StateBadge({ collection }: { collection: CollectionDto }) {
  return (
    <span className="collect-badge" data-state={collection.state}>
      {stateLabel(collection)}
    </span>
  );
}

interface RowsProps {
  collections: readonly CollectionDto[];
  scopeText: CollectionHistoryProps<CollectionDetailDto>['scopeText'];
  page: number;
  onPage: (page: number) => void;
  onOpen: (collection: CollectionDto) => void;
}

function Rows({ collections, scopeText, page, onPage, onOpen }: RowsProps) {
  const paged = paginate(collections, page, LIST_ROWS);
  return (
    <section className="team-list" aria-label="취합 목록">
      <ListHead title={`취합 ${collections.length}건`}>
        <Pager page={paged.page} pageCount={paged.pageCount} onChange={onPage} label="취합" />
      </ListHead>
      {collections.length === 0 ? (
        <p className="welfare-small">아직 요청한 취합이 없습니다.</p>
      ) : (
        <ul className="member-list" data-paged={paged.pageCount > 1 || undefined} style={{ '--page-rows': LIST_ROWS } as CSSProperties}>
          {paged.items.map((collection) => {
            const row = listRow(collection, scopeText(collection));
            return (
              <li className="member-item" key={collection.id}>
                <button type="button" className="member member-open" onClick={() => onOpen(collection)}>
                  <span className="member-info">
                    <span className="member-name">{row.title}</span>
                    <span className="member-meta">
                      <span>{row.meta}</span>
                    </span>
                  </span>
                  <StateBadge collection={collection} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** 취합 목록: 요청한 취합 모두(회수한 것도). 줄을 누르면 그때의 서명을 본다. */
export function CollectionHistory<Detail extends CollectionDetailDto>(props: CollectionHistoryProps<Detail>) {
  const { title, hint, userId, list, scopeText, source, onBack } = props;
  usePanelTitle(title);
  const { useFeatureLoad } = source;
  const { data, loading, error, reload } = useFeatureLoad(list);
  const [page, setPage] = useState(1);
  const [opened, setOpened] = useState<CollectionDto | null>(null);

  if (opened) {
    return (
      <>
        <FormTitle
          title={collectionTitle(opened)}
          level={2}
          onBack={() => setOpened(null)}
          actions={<StateBadge collection={data?.collections.find(({ id }) => id === opened.id) ?? opened} />}
        />
        <PastCollection id={opened.id} userId={userId} source={source} />
      </>
    );
  }
  return (
    <>
      <FormTitle title="취합 목록" level={2} onBack={onBack} backLabel="취합" />
      <LoadGuard empty={data === null} loading={loading} error={error} onRetry={reload}>
        {data && (
          <>
            <Rows collections={data.collections} scopeText={scopeText} page={page} onPage={setPage} onOpen={setOpened} />
            {data.collections.length > 0 && <p className="welfare-small">{hint}</p>}
          </>
        )}
      </LoadGuard>
    </>
  );
}
