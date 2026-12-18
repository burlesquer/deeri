import type { BoardPostDto } from '@deeri/shared';
import { useState } from 'react';
import { BackButton } from '../../../shared/ui/BackButton';
import { Button } from '../../../shared/ui/Button';
import { ConfirmDialog } from '../../../shared/ui/ConfirmDialog';
import { LoadGuard } from '../welfare/parts';
import { postDateTime } from './board-format';
import { CommentSection } from './CommentSection';
import { useTeamSpaceLoad, useTeamSpaceRequest } from './team-space-context';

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

/** 글 보기: 「◀ 목록」, 제목, 글쓴이와 시각, 내용, (권한이 있으면) 수정·삭제, 댓글. 글을 열면 서버가 읽음으로 표시한다. */
export function PostView({ id, onClose, onEdit, onRemoved }: PostViewProps) {
  const { data: post, loading, error, reload, setData } = useTeamSpaceLoad(
    () => window.deeri.teamSpace.post({ id }),
    id,
  );
  const [confirming, setConfirming] = useState(false);
  const removing = useTeamSpaceRequest();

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
        <div className="team-screen">
          <PostHead post={post} onClose={onClose} />
          <div className="space-post-body space-wrap">{post.body}</div>
          {(post.canEdit || post.canDelete) && (
            <div className="space-actions">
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
          <CommentSection post={post} onPost={setData} />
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
