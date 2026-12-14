import { OPERATOR_LIMITS, type MyFeedbackPageDto, type MyFeedbackSummaryDto } from '@deeri/shared';
import { useEffect, useState, type CSSProperties } from 'react';
import { useLoad } from '../../../shared/hooks/useLoad';
import { useRequest } from '../../../shared/hooks/useRequest';
import { Button } from '../../../shared/ui/Button';
import { FormTitle } from '../../../shared/ui/FormTitle';
import { ListHead } from '../../../shared/ui/ListHead';
import { Notice } from '../../../shared/ui/Notice';
import { Pager } from '../../../shared/ui/Pager';
import { LoadGuard } from '../welfare/parts';
import { MY_FEEDBACK_TAGS, shortDate } from './support-format';

export interface FeedbackListProps {
  /** 방금 한 일의 안내 (예: 의견을 전달했습니다) */
  notice: string | null;
  onClose: () => void;
  onOpen: (id: string) => void;
  onWrite: () => void;
}

const listTitle = (page: Pick<MyFeedbackPageDto, 'total' | 'unreadCount'>): string =>
  [`의견 ${page.total}개`, page.unreadCount > 0 ? `새 답글 ${page.unreadCount}개` : null].filter(Boolean).join(' · ');

function Row({ item, onOpen }: { item: MyFeedbackSummaryDto; onOpen: (id: string) => void }) {
  const tag = MY_FEEDBACK_TAGS[item.status];
  return (
    <li className="space-post-item">
      <button type="button" className="tx space-post-open" title={item.preview} onClick={() => onOpen(item.id)}>
        <span className="tag" data-tone={tag.tone}>
          {tag.label}
        </span>
        <span className="tx-merchant">{item.preview}</span>
        <span className="support-row-meta">
          {shortDate(item.createdAt)} · 글 {item.messageCount}개
        </span>
      </button>
    </li>
  );
}

/** 내가 보낸 의견 목록(게시판 목록과 같은 모양). 줄을 누르면 그 타래가 열린다. 쪽은 서버가 나눈다(최근에 글이 달린 것 먼저). */
export function FeedbackList({ notice, onClose, onOpen, onWrite }: FeedbackListProps) {
  const [page, setPage] = useState(1);
  const { data, loading, error, reload } = useLoad(useRequest(), () => window.deeri.support.feedbackList({ page }), String(page));

  // 의견이 지워져 쪽이 줄었으면 서버가 마지막 쪽으로 맞춰 준다: 쪽 번호도 따라간다.
  const served = data?.page;
  useEffect(() => {
    if (served !== undefined && served !== page) setPage(served);
  }, [served, page]);

  return (
    <div className="stack stack-tight">
      <FormTitle title="의견" level={2} onBack={onClose} backLabel="앱 정보" />
      {notice && <Notice>{notice}</Notice>}
      <LoadGuard empty={data === null} loading={loading} error={error} onRetry={reload}>
        {data && (
          <section className="welfare-list" aria-label="의견">
            <ListHead title={listTitle(data)} live>
              <span className="space-head-action">
                <Button variant="primary" size="small" onClick={onWrite}>
                  의견 보내기
                </Button>
              </span>
            </ListHead>
            {data.items.length === 0 ? (
              <Notice>아직 보낸 의견이 없습니다. 불편한 점이나 바라는 점을 보내 주세요.</Notice>
            ) : (
              <ul
                className="tx-list"
                data-paged={data.pageCount > 1 || undefined}
                style={{ '--page-rows': OPERATOR_LIMITS.myFeedbackPageSize } as CSSProperties}
              >
                {data.items.map((item) => (
                  <Row key={item.id} item={item} onOpen={onOpen} />
                ))}
              </ul>
            )}
            <div className="space-pager-row">
              <Pager page={data.page} pageCount={data.pageCount} onChange={setPage} label="의견" disabled={loading} />
            </div>
          </section>
        )}
      </LoadGuard>
    </div>
  );
}
