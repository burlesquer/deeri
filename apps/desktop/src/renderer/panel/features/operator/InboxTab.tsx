import { OPERATOR_LIMITS, type OperatorFeedbackPageDto } from '@deeri/shared';
import { useEffect, useState, type CSSProperties } from 'react';
import { memberLabel } from '../../../../common/team-info';
import { Button } from '../../../shared/ui/Button';
import { ConfirmDialog } from '../../../shared/ui/ConfirmDialog';
import { ErrorNotice } from '../../../shared/ui/ErrorNotice';
import { FormTitle } from '../../../shared/ui/FormTitle';
import { ListHead } from '../../../shared/ui/ListHead';
import { Notice } from '../../../shared/ui/Notice';
import { Pager } from '../../../shared/ui/Pager';
import { useDiscardGuard } from '../../../shared/ui/useDiscardGuard';
import { OPERATOR_FEEDBACK_TAGS, senderNote, senderShortName, shortDate } from '../support/support-format';
import { Talk, TalkComposer, type TalkMessage } from '../support/Talk';
import { LoadGuard } from '../welfare/parts';
import { useOperatorLoad, useOperatorRequest } from './OperatorScreen';

const THREAD_FULL_NOTICE = `한 의견에는 글을 ${OPERATOR_LIMITS.feedbackMessagesMax}개까지 쓸 수 있습니다.`;

const listTitle = (page: Pick<OperatorFeedbackPageDto, 'total' | 'newCount'>): string =>
  [`의견 ${page.total}개`, page.newCount > 0 ? `새 글 ${page.newCount}개` : null].filter(Boolean).join(' · ');

interface ThreadProps {
  id: string;
  onClose: () => void;
  onRemoved: () => void;
}

/** 의견 하나의 글타래와 답글 입력칸. 열면 서버가 그때까지의 글을 본 것으로 표시한다. */
function InboxThread({ id, onClose, onRemoved }: ThreadProps) {
  const { data: thread, loading, error, reload, setData } = useOperatorLoad(
    () => window.deeri.operator.feedbackThread({ id }),
    id,
    { refreshOnShown: false },
  );
  const [draft, setDraft] = useState('');
  const [confirming, setConfirming] = useState(false);
  /** 지우려고 고른 내 답글 */
  const [doomed, setDoomed] = useState<TalkMessage | null>(null);
  const sending = useOperatorRequest();
  const removing = useOperatorRequest();
  const removingMessage = useOperatorRequest();

  const send = async (): Promise<void> => {
    const updated = await sending.run(() => window.deeri.operator.replyFeedback({ id, body: draft }));
    if (!updated) return;
    setDraft('');
    setData(updated);
  };

  const remove = async (): Promise<void> => {
    const done = await removing.run(() => window.deeri.operator.deleteFeedback({ id }));
    if (!done) return;
    setConfirming(false);
    onRemoved();
  };

  const removeMessage = async (): Promise<void> => {
    if (!doomed) return;
    const result = await removingMessage.run(() => window.deeri.operator.deleteFeedbackMessage({ id, messageId: doomed.id }));
    if (!result) return;
    setDoomed(null);
    setData(result.thread);
  };

  const guard = useDiscardGuard({ dirty: draft.trim() !== '', busy: sending.busy, onClose });
  const full = (thread?.messages.length ?? 0) >= OPERATOR_LIMITS.feedbackMessagesMax;

  // 의견을 못 받았으면(그새 지워졌다) 다시 시도만으로는 빠져나갈 수 없으니 목록으로 가는 「◀ 목록」을 남긴다.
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
              viewer="operator"
              names={{ user: memberLabel(thread.sender), operator: '나' }}
              firstNote={senderNote(thread.sender, thread.os)}
              messages={thread.messages}
              onDelete={setDoomed}
              deleteDisabled={sending.busy}
            />
            {full ? (
              <Notice>{THREAD_FULL_NOTICE}</Notice>
            ) : (
              <TalkComposer
                label="답글 쓰기"
                placeholder="보낸 사람에게 전할 말"
                value={draft}
                onChange={setDraft}
                submitLabel="답글 보내기"
                busy={sending.busy}
                onSubmit={() => void send()}
              />
            )}
            <ErrorNotice error={sending.error} />
            <ConfirmDialog
              open={confirming}
              title="의견 삭제"
              message="이 의견과 주고받은 글을 모두 지웁니다. 보낸 사람에게도 보이지 않게 되고, 되돌릴 수 없습니다."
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
              message="이 글을 삭제할까요? 보낸 사람에게도 보이지 않게 되고, 되돌릴 수 없습니다."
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

interface ListProps {
  page: number;
  onPage: (page: number) => void;
  onOpen: (id: string) => void;
  onCounts: (newCount: number) => void;
}

function InboxList({ page, onPage, onOpen, onCounts }: ListProps) {
  const { data, loading, error, reload } = useOperatorLoad(() => window.deeri.operator.feedback({ page }), String(page));
  const served = data?.page;
  useEffect(() => {
    if (served !== undefined && served !== page) onPage(served);
  }, [served, page, onPage]);
  // 탭의 느낌표가 목록과 같은 수를 따라가게 한다.
  const newCount = data?.newCount;
  useEffect(() => {
    if (newCount !== undefined) onCounts(newCount);
  }, [newCount, onCounts]);

  return (
    <LoadGuard empty={data === null} loading={loading} error={error} onRetry={reload}>
      {data && (
        <section className="welfare-list" aria-label="의견함">
          <ListHead title={listTitle(data)} live />
          {data.items.length === 0 ? (
            <Notice>아직 받은 의견이 없습니다.</Notice>
          ) : (
            <ul className="tx-list" data-paged={data.pageCount > 1 || undefined} style={{ '--page-rows': data.pageSize } as CSSProperties}>
              {data.items.map((item) => {
                const tag = OPERATOR_FEEDBACK_TAGS[item.status];
                return (
                  <li className="space-post-item" key={item.id}>
                    <button type="button" className="tx space-post-open" title={item.preview} onClick={() => onOpen(item.id)}>
                      <span className="tag" data-tone={tag.tone}>
                        {tag.label}
                      </span>
                      <span className="tx-merchant">{item.preview}</span>
                      <span className="support-row-meta">
                        {senderShortName(item.sender)} · {shortDate(item.createdAt)} · 글 {item.messageCount}개
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <div className="space-pager-row">
            <Pager page={data.page} pageCount={data.pageCount} onChange={onPage} label="의견함" disabled={loading} />
          </div>
        </section>
      )}
    </LoadGuard>
  );
}

export interface InboxTabProps {
  /** 새 의견이나 새 글이 있는 타래 수가 바뀌었다 */
  onCounts: (newCount: number) => void;
}

/** 운영 › 의견함: 목록 → 타래. 목록으로 돌아올 때마다 그 쪽을 새로 받아 상태가 맞춰진다. */
export function InboxTab({ onCounts }: InboxTabProps) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  if (openId !== null) {
    return <InboxThread id={openId} onClose={() => setOpenId(null)} onRemoved={() => setOpenId(null)} />;
  }
  return <InboxList page={page} onPage={setPage} onOpen={setOpenId} onCounts={onCounts} />;
}
