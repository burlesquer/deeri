import type { BoardPostDto } from '@deeri/shared';
import { useLayoutEffect, useRef, useState } from 'react';
import { BackButton } from '../../../shared/ui/BackButton';
import { Button } from '../../../shared/ui/Button';
import { ConfirmDialog } from '../../../shared/ui/ConfirmDialog';
import { LoadGuard } from '../welfare/parts';
import { postDateTime } from './board-format';
import { CommentSection } from './CommentSection';
import { useTeamSpaceLoad, useTeamSpaceRequest } from './team-space-context';
import { POST_BODY_FOLD_HEIGHT, POST_BODY_FOLD_LINES, POST_BODY_FULL_HEIGHT, POST_BODY_TEXT_WIDTH } from './team-space-layout';
import { countVisibleLines } from './visible-lines';

export interface PostViewProps {
  id: string;
  onClose: () => void;
  onEdit: (post: BoardPostDto) => void;
  /** 글을 지웠다: 목록으로 돌아간다. */
  onRemoved: () => void;
}

function PostHead({ post, onClose }: { post: BoardPostDto; onClose: () => void }) {
  const edited = post.updatedAt ? ' · 수정됨' : '';
  return (
    <section className="team-head" aria-labelledby="space-post-title">
      <div className="space-title-row">
        <BackButton onClick={onClose} />
        <h2 className="space-post-title" id="space-post-title">
          {post.notice && <span className="space-notice-mark">공지</span>}
          <span className="space-wrap">{post.title}</span>
        </h2>
      </div>
      <p className="member-meta">
        <span>{post.authorLabel}</span>
        <span>
          {postDateTime(post.createdAt)}
          {edited}
        </span>
      </p>
    </section>
  );
}

/**
 * 글 보기: 「◀ 목록」, 제목, 글쓴이와 시각, 내용, (권한이 있으면) 수정·삭제, 댓글. 글을 열면 서버가 읽음으로 표시한다.
 * 긴 글은 내용 상자 안에서 넘겨 보고(막대 없음), 「크게 보기」로 펼친다: 펼친 동안에는 댓글을 접어 글 전체가 한 화면에 들어오게 한다.
 */
export function PostView({ id, onClose, onEdit, onRemoved }: PostViewProps) {
  const { data: post, loading, error, reload, setData } = useTeamSpaceLoad(
    () => window.deeri.teamSpace.post({ id }),
    id,
  );
  const [confirming, setConfirming] = useState(false);
  const [expanded, setExpanded] = useState(false);
  // 크게 보는 동안에도 작게 볼 때의 화면 높이를 지킨다: 창 높이가 바뀌지 않아, 창이 따라오는 사이 스크롤 막대가 잠깐 뜨는 일이 없다.
  const screenRef = useRef<HTMLDivElement>(null);
  const [heldHeight, setHeldHeight] = useState(0);
  const toggleExpanded = (): void => {
    if (!expanded) setHeldHeight(screenRef.current?.offsetHeight ?? 0);
    setExpanded(!expanded);
  };
  const [long, setLong] = useState(false);
  const removing = useTeamSpaceRequest();
  const body = post?.body ?? '';
  // 줄 수는 글꼴이 있어야 셀 수 있어 그린 뒤에 잰다. 글꼴이 늦게 실리면 다시 잰다.
  useLayoutEffect(() => {
    const measure = (): void => setLong(countVisibleLines(body, POST_BODY_TEXT_WIDTH) > POST_BODY_FOLD_LINES);
    measure();
    let alive = true;
    void document.fonts.ready.then(() => alive && measure());
    return () => {
      alive = false;
    };
  }, [body]);
  const folded = long && !expanded;

  const remove = async (): Promise<void> => {
    const done = await removing.run(() => window.deeri.teamSpace.removePost({ id }));
    if (!done) return;
    setConfirming(false);
    onRemoved();
  };

  const cancel = (): void => {
    removing.clearError();
    setConfirming(false);
  };

  // 글을 못 받았으면(그새 지워졌거나 연결 오류) 다시 시도만으로는 빠져나갈 수 없으니 목록으로 가는 길을 둔다.
  if (post === null && error) {
    return (
      <div className="stack">
        <div className="row">
          <BackButton onClick={onClose} />
        </div>
        <LoadGuard empty loading={loading} error={error} onRetry={reload}>
          {null}
        </LoadGuard>
      </div>
    );
  }

  return (
    <LoadGuard empty={post === null} loading={loading} error={error} onRetry={reload}>
      {post && (
        <div className="team-screen" ref={screenRef} style={long && expanded ? { minHeight: heldHeight } : undefined}>
          <PostHead post={post} onClose={onClose} />
          <div
            className="space-post-body space-wrap"
            data-folded={long || undefined}
            tabIndex={long ? 0 : undefined}
            style={long ? { maxHeight: folded ? POST_BODY_FOLD_HEIGHT : POST_BODY_FULL_HEIGHT } : undefined}
          >
            {post.body}
          </div>
          {(long || post.canEdit || post.canDelete) && (
            <div className="space-actions">
              {long && (
                <Button className="space-more" size="small" aria-expanded={expanded} onClick={toggleExpanded}>
                  {expanded ? '작게 보기 ▴' : '크게 보기 ▾'}
                </Button>
              )}
              {post.canEdit && (
                <Button size="small" onClick={() => onEdit(post)}>
                  수정
                </Button>
              )}
              {post.canDelete && (
                <Button size="small" onClick={() => setConfirming(true)}>
                  삭제
                </Button>
              )}
            </div>
          )}
          {!(long && expanded) && <CommentSection post={post} onPost={setData} />}
          <ConfirmDialog
            open={confirming}
            title="글 삭제"
            message="이 글과 댓글을 모두 지웁니다. 되돌릴 수 없습니다."
            confirmLabel="삭제"
            busy={removing.busy}
            error={removing.error?.message ?? null}
            onConfirm={() => void remove()}
            onCancel={cancel}
          />
        </div>
      )}
    </LoadGuard>
  );
}
