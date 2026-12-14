import { OPERATOR_LIMITS, type FeedbackAuthor, type FeedbackMessageDto } from '@deeri/shared';
import { useEffect, useId, useState, type FormEvent } from 'react';
import { Button } from '../../../shared/ui/Button';
import { Pager } from '../../../shared/ui/Pager';
import { cleanFeedbackText, counterText, dotDate, talkPages } from './support-format';

export interface TalkMessage extends FeedbackMessageDto {
  /** 아직 읽지 않은 상대의 글: 노란 「새 답글」 표시가 붙는다 */
  unread?: boolean;
  /** 보는 사람이 지울 수 있는 글: onDelete가 있으면 머리 줄 오른쪽에 「삭제」가 붙는다 */
  deletable?: boolean;
}

export interface TalkProps {
  messages: readonly TalkMessage[];
  /** 보는 사람. 그 사람의 글이 왼쪽(흰 상자), 상대의 글이 오른쪽(검정 상자)에 온다 */
  viewer: FeedbackAuthor;
  /** 글쓴이 이름 (예: 나 / 운영자 / 보낸 사람의 닉네임과 이름) */
  names: Readonly<Record<FeedbackAuthor, string>>;
  /** 첫 글 옆에 붙는 말(운영 화면의 운영체제). 보낸 사람의 화면에는 없다 */
  firstNote?: string;
  /** 글 하나를 지우려 한다. deletable인 글에만 「삭제」가 붙는다 */
  onDelete?: (message: TalkMessage) => void;
  deleteDisabled?: boolean;
}

/**
 * 글타래: 보낸 사람과 운영자의 글을 쓴 순서대로 말풍선으로 쌓는다. 의견 보내는 쪽과 운영 화면이 함께 쓴다.
 * 글이 많거나 길면 쪽으로 나눈다(목록은 스크롤 대신 쪽 넘김). 처음에는 가장 새 글이 있는 마지막 쪽을 보여 준다.
 */
export function Talk({ messages, viewer, names, firstNote, onDelete, deleteDisabled = false }: TalkProps) {
  const pages = talkPages(messages);
  const [page, setPage] = useState(pages.length);
  // 글이 덧붙어 쪽이 늘면 새 글이 있는 마지막 쪽으로 간다.
  useEffect(() => setPage(pages.length), [pages.length]);
  const shown = pages[Math.min(page, pages.length) - 1] ?? [];
  const firstId = messages[0]?.id;

  return (
    <div className="talk">
      {shown.map((message) => {
        const isFirst = message.id === firstId;
        const canDelete = onDelete !== undefined && message.deletable === true;
        return (
          <article
            key={message.id}
            className="talk-message"
            data-side={message.author === viewer ? 'left' : 'right'}
            aria-label={`${names[message.author]}의 글`}
          >
            <p className="talk-head">
              <span>
                {names[message.author]} · {dotDate(message.createdAt)}
              </span>
              {message.unread && (
                <span className="tag" data-tone="accent">
                  새 답글
                </span>
              )}
              {(isFirst || canDelete) && (
                <span className="talk-head-end">
                  {isFirst && firstNote && <span>{firstNote}</span>}
                  {canDelete && (
                    <Button
                      variant="link"
                      size="small"
                      className="talk-delete"
                      aria-label={`${dotDate(message.createdAt)}에 쓴 글 삭제`}
                      disabled={deleteDisabled}
                      onClick={() => onDelete(message)}
                    >
                      삭제
                    </Button>
                  )}
                </span>
              )}
            </p>
            <p className="talk-text space-wrap">{message.body}</p>
          </article>
        );
      })}
      <div className="space-pager-row">
        <Pager page={Math.min(page, pages.length)} pageCount={pages.length} onChange={setPage} label="글" />
      </div>
    </div>
  );
}

export interface TalkComposerProps {
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  submitLabel: string;
  busy: boolean;
  /** 입력칸 아래 글자 수 옆에 붙이는 안내 */
  hint?: string;
  onSubmit: () => void;
}

/** 입력칸에 한 번에 보이는 줄 수. 더 긴 글(feedbackBodyLinesMax줄까지)은 입력칸 안에서 넘겨 본다. */
const COMPOSER_ROWS = 6;

/** 타래 아래의 입력칸. 타래를 떠나는 것은 위의 「◀ 목록」이 맡으므로 여기에는 주 동작 버튼만 둔다. */
export function TalkComposer(props: TalkComposerProps) {
  const { label, placeholder, value, onChange, submitLabel, busy, hint, onSubmit } = props;
  const inputId = useId();
  const noteId = `${inputId}-note`;
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    if (value.trim() !== '') onSubmit();
  };

  return (
    <form className="stack stack-tight" onSubmit={submit} noValidate>
      <div className="field">
        <label className="field-label" htmlFor={inputId}>
          {label}
        </label>
        <textarea
          id={inputId}
          className="field-input talk-input space-wrap"
          rows={COMPOSER_ROWS}
          value={value}
          placeholder={placeholder}
          maxLength={OPERATOR_LIMITS.feedbackBodyMax}
          disabled={busy}
          onChange={(event) => onChange(cleanFeedbackText(event.target.value))}
          aria-describedby={noteId}
          spellCheck={false}
        />
        <p className="field-hint" id={noteId}>
          {counterText(value, OPERATOR_LIMITS.feedbackBodyMax)}
          {hint ? ` · ${hint}` : ''}
        </p>
      </div>
      <div className="form-actions">
        <Button type="submit" size="small" variant="primary" busy={busy} busyLabel="보내는 중" disabled={value.trim() === ''}>
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}
