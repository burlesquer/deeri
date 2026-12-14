import { TEAM_SPACE_LIMITS, type BoardCommentDto, type BoardPostDto } from '@deeri/shared';
import { useEffect, useState, type CSSProperties, type FormEvent } from 'react';
import { paginate } from '../../../shared/paginate';
import { CharacterSprite } from '../../../shared/sprite/CharacterSprite';
import { AlertMark } from '../../../shared/ui/AlertMark';
import { Button } from '../../../shared/ui/Button';
import { ConfirmDialog } from '../../../shared/ui/ConfirmDialog';
import { ErrorNotice } from '../../../shared/ui/ErrorNotice';
import { ListHead } from '../../../shared/ui/ListHead';
import { Notice } from '../../../shared/ui/Notice';
import { Pager } from '../../../shared/ui/Pager';
import { commentTime } from './board-format';
import { useTeamSpaceRequest } from './team-space-context';
import { COMMENTS_PAGE_SIZE } from './team-space-layout';
import { cleanLineInput, commentError, counterText } from './text-limits';

const SPRITE_SCALE = 2;
const FIRST_PAGE = 1;

interface CommentRowProps {
  comment: BoardCommentDto;
  busy: boolean;
  onRemove: (comment: BoardCommentDto) => void;
}

function CommentRow({ comment, busy, onRemove }: CommentRowProps) {
  return (
    <li className="member">
      <CharacterSprite character={comment.character} scale={SPRITE_SCALE} blink={false} />
      <div className="member-info">
        <p className="member-name">
          <span className="member-nick">{comment.authorNickname}</span>
          {comment.mine && <span className="member-me">나</span>}
          <span className="tx-date">{commentTime(comment.createdAt)}</span>
          {comment.isNew && <AlertMark label="새 댓글" />}
        </p>
        <p className="space-comment-text" title={comment.body}>
          {comment.body}
        </p>
      </div>
      {comment.canDelete && (
        <div className="member-actions">
          <Button variant="link" size="small" disabled={busy} onClick={() => onRemove(comment)}>
            삭제
          </Button>
        </div>
      )}
    </li>
  );
}

export interface CommentSectionProps {
  post: BoardPostDto;
  /** 댓글을 달거나 지운 뒤의 글 */
  onPost: (post: BoardPostDto) => void;
}

/** 댓글 목록(한 쪽씩)과 한 줄 입력. 댓글은 오래된 것 먼저이고, 새로 달면 마지막 쪽으로 간다. */
export function CommentSection({ post, onPost }: CommentSectionProps) {
  const [page, setPage] = useState(FIRST_PAGE);
  const [text, setText] = useState('');
  const [invalid, setInvalid] = useState<string | null>(null);
  /** 삭제해도 되는지 묻고 있는 댓글 */
  const [removing, setRemoving] = useState<BoardCommentDto | null>(null);
  const { run, busy, error, clearError } = useTeamSpaceRequest();
  const paged = paginate(post.comments, page, COMMENTS_PAGE_SIZE);
  const full = post.comments.length >= TEAM_SPACE_LIMITS.commentsPerPostMax;

  // 다른 글로 바뀌면 첫 쪽부터
  useEffect(() => setPage(FIRST_PAGE), [post.id]);

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    clearError();
    const message = commentError(text);
    setInvalid(message);
    if (message) return;
    const updated = await run(() => window.deeri.teamSpace.addComment({ postId: post.id, comment: { body: text } }));
    if (!updated) return;
    setText('');
    onPost(updated);
    setPage(Math.ceil(updated.comments.length / COMMENTS_PAGE_SIZE));
  };

  const remove = async (comment: BoardCommentDto): Promise<void> => {
    setInvalid(null);
    const updated = await run(() =>
      window.deeri.teamSpace.removeComment({ postId: post.id, commentId: comment.id }),
    );
    setRemoving(null);
    if (updated) onPost(updated);
  };

  return (
    <section className="team-list" aria-label="댓글">
      <ListHead title={`댓글 ${post.comments.length}개`}>
        <Pager page={paged.page} pageCount={paged.pageCount} onChange={setPage} label="댓글" />
      </ListHead>
      {post.comments.length > 0 && (
        <ul
          className="member-list"
          data-paged={paged.pageCount > 1 || undefined}
          style={{ '--page-rows': COMMENTS_PAGE_SIZE } as CSSProperties}
        >
          {paged.items.map((comment) => (
            <CommentRow key={comment.id} comment={comment} busy={busy} onRemove={setRemoving} />
          ))}
        </ul>
      )}
      {invalid ? <Notice tone="error">{invalid}</Notice> : <ErrorNotice error={error} />}
      <form className="space-comment-form" onSubmit={(event) => void submit(event)} noValidate>
        <input
          className="field-input space-comment-input"
          value={text}
          maxLength={TEAM_SPACE_LIMITS.commentMax}
          placeholder={full ? '댓글이 가득 찼습니다' : '댓글을 적어 주세요'}
          aria-label="댓글"
          disabled={busy || full}
          spellCheck={false}
          onChange={(event) => {
            setText(cleanLineInput(event.target.value, TEAM_SPACE_LIMITS.commentMax));
            setInvalid(null);
          }}
        />
        <span className="space-counter" aria-hidden="true">
          {counterText(text, TEAM_SPACE_LIMITS.commentMax)}
        </span>
        <Button type="submit" size="small" variant="primary" busy={busy} busyLabel="등록 중" disabled={full}>
          등록
        </Button>
      </form>
      <ConfirmDialog
        open={removing !== null}
        title="댓글 삭제"
        message={removing ? `「${removing.body}」 댓글을 삭제할까요? 삭제한 뒤에는 되돌릴 수 없습니다.` : undefined}
        confirmLabel="삭제"
        busy={busy && removing !== null}
        onConfirm={() => removing && void remove(removing)}
        onCancel={() => setRemoving(null)}
      />
    </section>
  );
}
