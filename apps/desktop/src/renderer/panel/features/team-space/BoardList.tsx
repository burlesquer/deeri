import { TEAM_SPACE_LIMITS, type BoardPostSummaryDto } from '@deeri/shared';
import { useEffect, type CSSProperties } from 'react';
import { AlertMark } from '../../../shared/ui/AlertMark';
import { Button } from '../../../shared/ui/Button';
import { ListHead } from '../../../shared/ui/ListHead';
import { Notice } from '../../../shared/ui/Notice';
import { Pager } from '../../../shared/ui/Pager';
import { LoadGuard } from '../welfare/parts';
import { boardListTitle, postDay } from './board-format';
import { useTeamSpaceLoad } from './team-space-context';

export interface BoardListProps {
  page: number;
  onPage: (page: number) => void;
  onOpen: (id: string) => void;
  onWrite: () => void;
}

function PostRow({ post, onOpen }: { post: BoardPostSummaryDto; onOpen: (id: string) => void }) {
  const marked = post.unread || post.newComments;
  const markLabel = post.unread ? '안 읽은 글' : '내 글에 새 댓글';
  return (
    <li className="space-post-item">
      <button type="button" className="tx space-post-open" title={post.title} onClick={() => onOpen(post.id)}>
        {post.notice && <span className="space-notice-mark">공지</span>}
        {marked && <AlertMark label={markLabel} />}
        <span className="tx-merchant space-post-title">
          <span className="space-post-text">{post.title}</span>
          {post.commentCount > 0 && <span className="space-post-count">[{post.commentCount}]</span>}
        </span>
        <span className="space-post-by">
          {post.authorNickname} · {postDay(post.createdAt)}
        </span>
      </button>
    </li>
  );
}

/** 게시판 목록 한 쪽. 글쓰기는 제목 줄 오른쪽, 쪽 이동은 목록 아래 가운데.
 *  쪽은 서버가 나눈다(공지 먼저, 그다음 최신순). 열 때마다 새로 받아 읽음 표시가 맞춰진다. */
export function BoardList({ page, onPage, onOpen, onWrite }: BoardListProps) {
  const { data, loading, error, reload } = useTeamSpaceLoad(() => window.deeri.teamSpace.posts({ page }), String(page));

  // 글이 지워져 쪽이 줄었으면 서버가 마지막 쪽으로 맞춰 준다: 쪽 번호도 따라간다.
  const served = data?.page;
  useEffect(() => {
    if (served !== undefined && served !== page) onPage(served);
  }, [served, page, onPage]);

  const rows = TEAM_SPACE_LIMITS.postsPageSize;
  return (
    <div className="stack stack-tight">
      <LoadGuard empty={data === null} loading={loading} error={error} onRetry={reload}>
        {data && (
          <section className="welfare-list" aria-label="게시판">
            <ListHead title={boardListTitle(data)} live>
              <span className="space-head-action">
                <Button variant="primary" size="small" onClick={onWrite}>
                  글쓰기
                </Button>
              </span>
            </ListHead>
            {data.items.length === 0 ? (
              <Notice>아직 글이 없습니다. 첫 글을 올려 보세요.</Notice>
            ) : (
              <ul
                className="tx-list"
                data-paged={data.pageCount > 1 || undefined}
                style={{ '--page-rows': rows } as CSSProperties}
              >
                {data.items.map((post) => (
                  <PostRow key={post.id} post={post} onOpen={onOpen} />
                ))}
              </ul>
            )}
            <div className="space-pager-row">
              <Pager page={data.page} pageCount={data.pageCount} onChange={onPage} label="게시판" disabled={loading} />
            </div>
          </section>
        )}
      </LoadGuard>
    </div>
  );
}
