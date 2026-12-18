import type { AssetListDto } from '@deeri/shared';
import { useState, type CSSProperties, type ReactNode } from 'react';
import { paginate } from '../../../shared/paginate';
import { Button } from '../../../shared/ui/Button';
import { ConfirmDialog } from '../../../shared/ui/ConfirmDialog';
import { ListHead } from '../../../shared/ui/ListHead';
import { Pager } from '../../../shared/ui/Pager';
import type { ItemRow } from './asset-rows';
import { useAssetsRequest } from './assets-context';
// 줄 모양은 팀 관리의 팀원 줄과 같은 것을 쓴다.
import '../team/team.css';

const FIRST_PAGE = 1;
const LIST_LABEL = '내 자산';

export interface ItemListProps {
  /** 목록 위의 제목 (예: 내 자산 4건 · 공용 2건) */
  title: string;
  rows: readonly ItemRow[];
  /** 한 쪽의 줄 수 */
  pageRows: number;
  onEdit: (row: ItemRow) => void;
  /** 삭제의 응답: 새 목록 */
  onRemoved: (list: AssetListDto) => void;
  onAdd: () => void;
}

export interface ItemRowsProps {
  title: string;
  rows: readonly ItemRow[];
  pageRows: number;
  emptyText: string;
  /** 줄 오른쪽 끝의 버튼들. 없으면 보기만 한다 */
  actions?: (row: ItemRow) => ReactNode;
}

/** 자산 줄들: 제목과 쪽 넘기기, 줄 */
export function ItemRows({ title, rows, pageRows, emptyText, actions }: ItemRowsProps) {
  const [page, setPage] = useState(FIRST_PAGE);
  // 줄이 줄어 보던 쪽이 없어지면 마지막 쪽으로 맞춰진다.
  const paged = paginate(rows, page, pageRows);

  return (
    <section className="team-list" aria-label={title}>
      <ListHead title={title}>
        <Pager page={paged.page} pageCount={paged.pageCount} onChange={setPage} label={LIST_LABEL} />
      </ListHead>
      {rows.length === 0 ? (
        <p className="welfare-card welfare-card-empty">{emptyText}</p>
      ) : (
        <ul
          className="member-list"
          data-paged={paged.pageCount > 1 || undefined}
          style={{ '--page-rows': pageRows } as CSSProperties}
        >
          {paged.items.map((row) => (
            <li className="member" key={row.id}>
              <div className="member-info">
                <p className="member-name">
                  <span className="member-nick" title={row.title}>
                    {row.title}
                  </span>
                </p>
                <p className="member-meta" title={row.meta.join(' · ')}>
                  {row.meta.map((part, index) => (
                    // 같은 글자가 두 번 나올 수 있어 자리를 key로 쓴다(줄 안에서 순서가 바뀌지 않는다).
                    <span key={index}>{part}</span>
                  ))}
                </p>
              </div>
              {actions && <div className="member-actions">{actions(row)}</div>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** 내 자산 목록: 쪽으로 넘기고, 줄마다 수정·삭제, 아래에 추가 버튼. 잠금이 없어 언제든 고친다. 삭제는 확인 창을 거친다. */
export function ItemList({ title, rows, pageRows, onEdit, onRemoved, onAdd }: ItemListProps) {
  const [target, setTarget] = useState<ItemRow | null>(null);
  const removing = useAssetsRequest();

  const confirmRemove = async (): Promise<void> => {
    if (!target) return;
    const list = await removing.run(() => window.deeri.assets.removeItem({ id: target.id }));
    if (!list) return;
    setTarget(null);
    onRemoved(list);
  };

  const closeConfirm = (): void => {
    removing.clearError();
    setTarget(null);
  };

  return (
    <>
      <ItemRows
        title={title}
        rows={rows}
        pageRows={pageRows}
        emptyText="적어 둔 자산이 없습니다."
        actions={(row) => (
          <>
            <Button size="small" aria-label={`${row.title} 수정`} onClick={() => onEdit(row)}>
              수정
            </Button>
            <Button size="small" aria-label={`${row.title} 삭제`} onClick={() => setTarget(row)}>
              삭제
            </Button>
          </>
        )}
      />
      <section className="team-leave">
        <Button size="small" onClick={onAdd}>
          자산 추가
        </Button>
      </section>
      <ConfirmDialog
        open={target !== null}
        title="자산 삭제"
        message={target ? `${target.title}\n이 줄을 지울까요? 지운 뒤에는 되돌릴 수 없습니다.` : ''}
        confirmLabel="삭제"
        busy={removing.busy}
        error={removing.error?.message}
        onConfirm={() => void confirmRemove()}
        onCancel={closeConfirm}
      />
    </>
  );
}
