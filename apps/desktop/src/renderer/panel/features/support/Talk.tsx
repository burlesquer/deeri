import { OPERATOR_LIMITS, type FeedbackAuthor, type FeedbackMessageDto } from '@deeri/shared';
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { PixelIcon } from '../../../shared/sprite/PixelIcon';
import { Button } from '../../../shared/ui/Button';
import {
  cleanFeedbackText,
  counterText,
  TALK_COMPOSER_ROWS,
  TALK_VIEW_MAX_HEIGHT,
  talkScrollEdges,
  talkStamp,
  type TalkScrollEdges,
} from './support-format';

export interface TalkMessage extends FeedbackMessageDto {
  /** 아직 읽지 않은 상대의 글: 노란 「새 답글」 표시가 붙는다 */
  unread?: boolean;
  /** 보는 사람이 지울 수 있는 글: onDelete가 있으면 머리 줄 오른쪽에 「삭제」가 붙는다 */
  deletable?: boolean;
}

export interface TalkProps {
  messages: readonly TalkMessage[];
  /** 보는 사람. 그 사람의 글이 오른쪽(검정 상자), 상대의 글이 왼쪽(흰 상자)에 온다 */
  viewer: FeedbackAuthor;
  /** 글쓴이 이름 (예: 나 / 운영자 / 보낸 사람의 닉네임과 이름) */
  names: Readonly<Record<FeedbackAuthor, string>>;
  /** 첫 글 옆에 붙는 말(운영 화면의 운영체제). 보낸 사람의 화면에는 없다 */
  firstNote?: string;
  /** 글 하나를 지우려 한다. deletable인 글에만 「삭제」가 붙는다 */
  onDelete?: (message: TalkMessage) => void;
  deleteDisabled?: boolean;
  /** 마지막 글 아래에 함께 넘겨 볼 것 (예: 아직 답글이 없다는 한 줄) */
  children?: ReactNode;
}

/** 8×8 화살표를 제 크기(8px)로 그린다. */
const ARROW_SCALE = 1;
/** 「이전 글」을 한 번 누를 때 넘기는 양: 보이는 높이의 이만큼(읽던 줄이 화면에 남는다) */
const SCROLL_STEP = 0.8;
const NO_EDGES: TalkScrollEdges = { above: false, below: false };
const VIEW_STYLE = { '--talk-view-max': `${TALK_VIEW_MAX_HEIGHT}px` } as CSSProperties;

/**
 * 글타래: 보낸 사람과 운영자의 글을 쓴 순서대로 말풍선으로 쌓는다. 의견 보내는 쪽과 운영 화면이 함께 쓴다.
 * 대화라서 쪽으로 나누지 않는다: 글이 길어지면 글타래 안에서만 넘겨 보고(스크롤 막대는 그리지 않는다), 화면은 늘어나지 않는다.
 * 아래에서부터 쌓는 상자라 열면 가장 새 글이 보이고, 가려진 글이 있는 쪽에는 점선 띠(「이전 글」 / 「최근 글로」)가 뜬다.
 */
export function Talk({ messages, viewer, names, firstNote, onDelete, deleteDisabled = false, children }: TalkProps) {
  const viewRef = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState<TalkScrollEdges>(NO_EDGES);

  const sync = useCallback(() => {
    const view = viewRef.current;
    if (!view) return;
    const next = talkScrollEdges(view);
    setEdges((shown) => (shown.above === next.above && shown.below === next.below ? shown : next));
  }, []);

  // 글이 늘거나 줄 때, 글꼴이 늦게 실려 줄 수가 바뀔 때도 다시 잰다.
  useEffect(() => {
    const view = viewRef.current;
    const list = view?.firstElementChild;
    if (!view || !list) return undefined;
    const observer = new ResizeObserver(sync);
    observer.observe(view);
    observer.observe(list);
    return () => observer.disconnect();
  }, [sync]);

  // 맨 아래 글이 바뀌면(글이 덧붙었거나 맨 아래 글을 지웠으면) 위로 올려 보던 중이어도 가장 새 글로 간다.
  const lastId = messages.at(-1)?.id;
  useEffect(() => {
    viewRef.current?.scrollTo({ top: 0 });
  }, [lastId]);

  const firstId = messages[0]?.id;
  const older = (): void => {
    const view = viewRef.current;
    view?.scrollBy({ top: -view.clientHeight * SCROLL_STEP });
  };
  const newest = (): void => viewRef.current?.scrollTo({ top: 0 });
  // 띠는 끝에 닿으면 사라진다: 초점을 쥔 채 사라지지 않게 눌러도 초점을 받지 않는다.
  const keepFocus = (event: MouseEvent): void => event.preventDefault();

  return (
    <div className="talk" style={VIEW_STYLE}>
      {/* 키보드로는 이 상자에 초점을 두고 화살표·Page Up/Down으로 넘긴다. */}
      <div className="talk-view" ref={viewRef} onScroll={sync} tabIndex={0} role="group" aria-label="주고받은 글">
        <div className="talk-list">
          {messages.map((message) => {
            const isFirst = message.id === firstId;
            const canDelete = onDelete !== undefined && message.deletable === true;
            const stamp = talkStamp(message.createdAt);
            return (
              <article
                key={message.id}
                className="talk-message"
                data-own={message.author === viewer || undefined}
                aria-label={`${names[message.author]}의 글`}
              >
                <p className="talk-head">
                  <span>
                    {names[message.author]} · {stamp}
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
                          aria-label={`${stamp}에 쓴 글 삭제`}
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
          {children}
        </div>
      </div>
      {/* 띠는 마우스로 넘기는 손잡이다. 화면 낭독기는 글을 순서대로 읽으므로 띠를 알리지 않는다. */}
      {edges.above && (
        <button type="button" className="talk-more" data-edge="top" tabIndex={-1} aria-hidden="true" onMouseDown={keepFocus} onClick={older}>
          <PixelIcon name="arrowUp" scale={ARROW_SCALE} />
          이전 글
        </button>
      )}
      {edges.below && (
        <button type="button" className="talk-more" data-edge="bottom" tabIndex={-1} aria-hidden="true" onMouseDown={keepFocus} onClick={newest}>
          <PixelIcon name="arrowDown" scale={ARROW_SCALE} />
          최근 글로
        </button>
      )}
    </div>
  );
}

export interface TalkComposerProps {
  /** 입력칸의 이름. 화면에는 입력칸 안의 안내(placeholder)만 보이고, 이 이름은 화면 낭독기가 읽는다 */
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  submitLabel: string;
  busy: boolean;
  /** 글자 수 옆에 붙이는 안내 */
  hint?: string;
  onSubmit: () => void;
}

/**
 * 타래 아래의 입력칸: 입력칸 아래 한 줄에 글자 수와 주 동작 버튼을 둔다.
 * 타래를 떠나는 것은 위의 「◀ 목록」이 맡으므로 「취소」는 없다.
 */
export function TalkComposer(props: TalkComposerProps) {
  const { label, placeholder, value, onChange, submitLabel, busy, hint, onSubmit } = props;
  const noteId = useId();
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    if (value.trim() !== '') onSubmit();
  };

  return (
    <form className="talk-composer" onSubmit={submit} noValidate>
      <textarea
        className="field-input talk-input space-wrap"
        rows={TALK_COMPOSER_ROWS}
        value={value}
        placeholder={placeholder}
        maxLength={OPERATOR_LIMITS.feedbackBodyMax}
        disabled={busy}
        onChange={(event) => onChange(cleanFeedbackText(event.target.value))}
        aria-label={label}
        aria-describedby={noteId}
        spellCheck={false}
      />
      <div className="form-actions">
        <p className="form-actions-summary" id={noteId}>
          {counterText(value, OPERATOR_LIMITS.feedbackBodyMax)}
          {hint ? ` · ${hint}` : ''}
        </p>
        <Button type="submit" size="small" variant="primary" busy={busy} busyLabel="보내는 중" disabled={value.trim() === ''}>
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}
