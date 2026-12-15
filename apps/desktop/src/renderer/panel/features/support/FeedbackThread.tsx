import { OPERATOR_LIMITS, type MyFeedbackThreadDto } from '@deeri/shared';
import { useState } from 'react';
import { useLoad } from '../../../shared/hooks/useLoad';
import { useRequest } from '../../../shared/hooks/useRequest';
import { Button } from '../../../shared/ui/Button';
import { ConfirmDialog } from '../../../shared/ui/ConfirmDialog';
import { ErrorNotice } from '../../../shared/ui/ErrorNotice';
import { FormTitle } from '../../../shared/ui/FormTitle';
import { Notice } from '../../../shared/ui/Notice';
import { useDiscardGuard } from '../../../shared/ui/useDiscardGuard';
import { LoadGuard } from '../welfare/parts';
import { Talk, TalkComposer, type TalkMessage } from './Talk';

const NAMES = { user: '나', operator: '운영자' } as const;
const THREAD_FULL_NOTICE = `한 의견에는 글을 ${OPERATOR_LIMITS.feedbackMessagesMax}개까지 쓸 수 있습니다. 더 전할 말은 새 의견으로 보내 주세요.`;

/** 글을 지우고 받은 타래에, 화면에 있던 「새 답글」 표시를 그대로 옮긴다(지운다고 읽은 것이 되지는 않는다). */
const keepUnread = (next: MyFeedbackThreadDto, shown: MyFeedbackThreadDto | null): MyFeedbackThreadDto => {
  const unread = new Set(shown?.messages.filter((message) => message.unread).map((message) => message.id));
  return { ...next, messages: next.messages.map((message) => ({ ...message, unread: message.unread || unread.has(message.id) })) };
};

export interface FeedbackThreadProps {
  id: string;
  onClose: () => void;
  /** 의견을 지웠다(마지막 남은 글을 지운 것도): 목록으로 돌아간다 */
  onRemoved: () => void;
}

/** 내 의견 하나의 글타래: 내 글과 운영자의 답글, 이어 쓰는 입력칸. 열면 서버가 그 답글들을 읽은 것으로 표시한다. */
export function FeedbackThread({ id, onClose, onRemoved }: FeedbackThreadProps) {
  const { data: thread, loading, error, reload, setData } = useLoad(
    useRequest(),
    () => window.deeri.support.feedbackThread({ id }),
    id,
    // 다시 받으면 「새 답글」 표시가 사라지고 보던 쪽이 바뀐다: 열 때 한 번만 받는다.
    { refreshOnShown: false },
  );
  const [draft, setDraft] = useState('');
  const [confirming, setConfirming] = useState(false);
  /** 지우려고 고른 글 */
  const [doomed, setDoomed] = useState<TalkMessage | null>(null);
  const sending = useRequest();
  const removing = useRequest();
  const removingMessage = useRequest();

  const send = async (): Promise<void> => {
    const updated = await sending.run(() => window.deeri.support.appendFeedback({ id, body: draft }));
    if (!updated) return;
    setDraft('');
    setData(updated);
  };

  const remove = async (): Promise<void> => {
    const done = await removing.run(() => window.deeri.support.deleteFeedback({ id }));
    if (!done) return;
    setConfirming(false);
    onRemoved();
  };

  const removeMessage = async (): Promise<void> => {
    if (!doomed) return;
    const result = await removingMessage.run(() => window.deeri.support.deleteFeedbackMessage({ id, messageId: doomed.id }));
    if (!result) return;
    setDoomed(null);
    // 마지막 남은 글이었으면 의견도 사라졌다.
    if (result.thread === null) onRemoved();
    else setData(keepUnread(result.thread, thread));
  };

  // 쓰던 글이 있으면 「◀ 목록」과 Esc가 버려도 되는지 묻는다.
  const guard = useDiscardGuard({ dirty: draft.trim() !== '', busy: sending.busy, onClose });
  const full = (thread?.messages.length ?? 0) >= OPERATOR_LIMITS.feedbackMessagesMax;
  const answered = thread?.messages.some((message) => message.author === 'operator') ?? false;

  return (
    <div className="stack stack-tight">
      <FormTitle
        title="의견"
        level={2}
        onBack={guard.requestClose}
        backDisabled={sending.busy}
        actions={
          thread && (
            <Button size="small" onClick={() => setConfirming(true)} disabled={sending.busy}>
              의견 삭제
            </Button>
          )
        }
      />
      <LoadGuard empty={thread === null} loading={loading} error={error} onRetry={reload}>
        {thread && (
          <>
            <Talk
              viewer="user"
              names={NAMES}
              messages={thread.messages}
              onDelete={setDoomed}
              deleteDisabled={sending.busy}
            >
              {!answered && (
                <p className="talk-empty">
                  {thread.status === 'received' ? '아직 확인 전입니다.' : '운영자가 확인했습니다. 아직 답글은 없습니다.'}
                </p>
              )}
            </Talk>
            {full ? (
              <Notice>{THREAD_FULL_NOTICE}</Notice>
            ) : (
              <TalkComposer
                label="이어서 쓰기"
                placeholder="운영자에게 더 전할 말"
                value={draft}
                onChange={setDraft}
                submitLabel="보내기"
                busy={sending.busy}
                onSubmit={() => void send()}
              />
            )}
            <ErrorNotice error={sending.error} />
            <ConfirmDialog
              open={confirming}
              title="의견 삭제"
              message="이 의견과 주고받은 글을 모두 지웁니다. 운영자에게도 보이지 않게 되고, 되돌릴 수 없습니다."
              confirmLabel="삭제"
              busy={removing.busy}
              error={removing.error?.message ?? null}
              onConfirm={() => void remove()}
              onCancel={() => {
                removing.clearError();
                setConfirming(false);
              }}
            />
            <ConfirmDialog
              open={doomed !== null}
              title="글 삭제"
              message={
                thread.messages.length > 1
                  ? '이 글을 삭제할까요? 운영자에게도 보이지 않게 되고, 되돌릴 수 없습니다.'
                  : '이 글을 삭제할까요? 하나 남은 글이라 의견도 함께 사라지고, 되돌릴 수 없습니다.'
              }
              confirmLabel="삭제"
              busy={removingMessage.busy}
              error={removingMessage.error?.message ?? null}
              onConfirm={() => void removeMessage()}
              onCancel={() => {
                removingMessage.clearError();
                setDoomed(null);
              }}
            />
          </>
        )}
      </LoadGuard>
      {guard.dialog}
    </div>
  );
}
