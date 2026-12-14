import { noticeSchema, OPERATOR_LIMITS, type OperatorNoticeDto } from '@deeri/shared';
import { useEffect, useState, type CSSProperties, type FormEvent } from 'react';
import { fieldErrors } from '../../../../common/validation';
import { Button } from '../../../shared/ui/Button';
import { ConfirmDialog } from '../../../shared/ui/ConfirmDialog';
import { isDirty } from '../../../shared/ui/discard-guard';
import { ErrorNotice } from '../../../shared/ui/ErrorNotice';
import { FormActions } from '../../../shared/ui/FormActions';
import { FormTitle } from '../../../shared/ui/FormTitle';
import { ListHead } from '../../../shared/ui/ListHead';
import { Notice } from '../../../shared/ui/Notice';
import { Pager } from '../../../shared/ui/Pager';
import { useDiscardGuard } from '../../../shared/ui/useDiscardGuard';
import { canDeleteNotice, cleanText, counterText, NOTICE_STATE_HINTS, NOTICE_TAGS } from '../support/support-format';
import { charsPerLine, CONTENT_WIDTH, SMALL_GLYPH, worstWrappedLines } from '../team-space/team-space-layout';
import { TextArea } from '../team-space/TextArea';
import { LoadGuard } from '../welfare/parts';
import { useOperatorLoad, useOperatorRequest } from './OperatorScreen';

const L = OPERATOR_LIMITS;
const ROWS = worstWrappedLines(L.noticeBodyMax, L.noticeBodyLinesMax, charsPerLine(CONTENT_WIDTH - 22, SMALL_GLYPH));

function Tag({ status }: { status: OperatorNoticeDto['status'] }) {
  const tag = NOTICE_TAGS[status];
  return (
    <span className="tag" data-tone={tag.tone}>
      {tag.label}
    </span>
  );
}

interface FormValues {
  body: string;
}

interface NoticeFormProps {
  /** 고칠 공지. 없으면 새 공지 */
  current?: OperatorNoticeDto;
  onClose: () => void;
  onSaved: (notice: OperatorNoticeDto) => void;
}

/** 공지 쓰기·고치기. 내용만 받는다: 쓰면 바로 게시되고, 내린 공지를 고치면 다시 게시된다. */
function NoticeForm({ current, onClose, onSaved }: NoticeFormProps) {
  const republish = current ? canDeleteNotice(current.status) : false;
  const [initial] = useState<FormValues>(() => ({ body: current?.body ?? '' }));
  const [values, setValues] = useState<FormValues>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const { run, busy, error, clearError } = useOperatorRequest();

  const change = (patch: Partial<FormValues>): void => {
    setValues((value) => ({ ...value, ...patch }));
    setErrors({});
  };

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    const parsed = noticeSchema.safeParse(values);
    setErrors(fieldErrors(noticeSchema, values));
    if (!parsed.success) return;
    const saved = await run(() =>
      current
        ? window.deeri.operator.updateNotice({ id: current.id, notice: parsed.data })
        : window.deeri.operator.createNotice(parsed.data),
    );
    if (saved) onSaved(saved);
  };

  const close = (): void => {
    clearError();
    onClose();
  };
  const guard = useDiscardGuard({ dirty: isDirty(initial, values), busy, onClose: close });
  const title = !current ? '공지 쓰기' : republish ? '공지 다시 게시' : '공지 고치기';
  const hint = !current
    ? '게시하면 모든 사용자의 「내 정보」에 느낌표가 붙습니다.'
    : republish
      ? '저장하면 다시 게시됩니다. 모든 사용자에게 새 글로 보입니다.'
      : '저장하면 바로 반영됩니다. 이미 읽은 사람에게 다시 알리지는 않습니다.';

  return (
    <section className="stack stack-tight" aria-label={title}>
      <FormTitle title={title} level={2} />
      <form className="stack stack-tight support-small-area" onSubmit={(event) => void submit(event)} noValidate>
        <TextArea
          label={`내용 (${L.noticeBodyLinesMax}줄까지)`}
          value={values.body}
          onChange={(text) => change({ body: cleanText(text, L.noticeBodyMax, L.noticeBodyLinesMax) })}
          rows={ROWS}
          maxLength={L.noticeBodyMax}
          hint={counterText(values.body, L.noticeBodyMax)}
          error={errors['body']}
          disabled={busy}
        />
        <p className="support-hint">{hint}</p>
        <ErrorNotice error={error} />
        <FormActions onCancel={guard.requestClose} cancelDisabled={busy}>
          <Button type="submit" size="small" variant="primary" busy={busy} busyLabel={current ? '저장 중' : '게시 중'}>
            {!current ? '게시' : republish ? '다시 게시' : '저장'}
          </Button>
        </FormActions>
      </form>
      {guard.dialog}
    </section>
  );
}

interface NoticeViewProps {
  notice: OperatorNoticeDto;
  onClose: () => void;
  onEdit: () => void;
  onChanged: (notice: OperatorNoticeDto) => void;
  onRemoved: () => void;
}

/** 공지 보기: 상태, 내용, 지금 어떻게 보이는지, 상태에 맞는 동작. 내리기와 삭제는 확인 창을 거친다. */
function NoticeView({ notice, onClose, onEdit, onChanged, onRemoved }: NoticeViewProps) {
  const [asking, setAsking] = useState<'withdraw' | 'delete' | null>(null);
  const acting = useOperatorRequest();
  const deletable = canDeleteNotice(notice.status);

  const confirm = async (): Promise<void> => {
    if (asking === 'withdraw') {
      const updated = await acting.run(() => window.deeri.operator.withdrawNotice({ id: notice.id }));
      if (!updated) return;
      setAsking(null);
      onChanged(updated);
      return;
    }
    const done = await acting.run(() => window.deeri.operator.deleteNotice({ id: notice.id }));
    if (!done) return;
    setAsking(null);
    onRemoved();
  };

  return (
    <div className="stack stack-tight">
      <FormTitle title="공지 보기" level={2} onBack={onClose} />
      <p className="support-actions">
        <Tag status={notice.status} />
      </p>
      <div className="notice-view-body space-wrap">{notice.body}</div>
      <p className="support-hint">{NOTICE_STATE_HINTS[notice.status]}</p>
      {!deletable && <p className="support-hint">삭제하려면 먼저 내려야 합니다.</p>}
      <div className="space-actions">
        <Button size="small" onClick={onEdit}>
          {deletable ? '고쳐서 다시 게시' : '고치기'}
        </Button>
        {deletable ? (
          <Button size="small" onClick={() => setAsking('delete')}>
            삭제
          </Button>
        ) : (
          <Button size="small" onClick={() => setAsking('withdraw')}>
            내리기
          </Button>
        )}
      </div>
      <ConfirmDialog
        open={asking !== null}
        title={asking === 'delete' ? '공지 삭제' : '공지 내리기'}
        message={
          asking === 'delete'
            ? '이 공지를 지웁니다. 되돌릴 수 없습니다.'
            : '사용자 화면에서 바로 사라집니다. 내린 뒤에는 고쳐서 다시 게시하거나 삭제할 수 있습니다.'
        }
        confirmLabel={asking === 'delete' ? '삭제' : '내리기'}
        busy={acting.busy}
        error={acting.error?.message ?? null}
        onConfirm={() => void confirm()}
        onCancel={() => {
          acting.clearError();
          setAsking(null);
        }}
      />
    </div>
  );
}

interface NoticeListProps {
  page: number;
  onPage: (page: number) => void;
  onOpen: (notice: OperatorNoticeDto) => void;
  onWrite: () => void;
}

function NoticeList({ page, onPage, onOpen, onWrite }: NoticeListProps) {
  const { data, loading, error, reload } = useOperatorLoad(() => window.deeri.operator.notices({ page }), String(page));
  const served = data?.page;
  useEffect(() => {
    if (served !== undefined && served !== page) onPage(served);
  }, [served, page, onPage]);

  return (
    <LoadGuard empty={data === null} loading={loading} error={error} onRetry={reload}>
      {data && (
        <section className="welfare-list" aria-label="공지">
          <ListHead title={`공지 ${data.total}개`} live>
            <span className="space-head-action">
              <Button variant="primary" size="small" onClick={onWrite}>
                공지 쓰기
              </Button>
            </span>
          </ListHead>
          {data.items.length === 0 ? (
            <Notice>아직 공지가 없습니다. 첫 공지를 써 보세요.</Notice>
          ) : (
            <ul className="tx-list" data-paged={data.pageCount > 1 || undefined} style={{ '--page-rows': data.pageSize } as CSSProperties}>
              {data.items.map((notice) => (
                <li className="space-post-item" key={notice.id}>
                  <button type="button" className="tx space-post-open" title={notice.body} onClick={() => onOpen(notice)}>
                    <Tag status={notice.status} />
                    <span className="tx-merchant">{notice.body}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="space-pager-row">
            <Pager page={data.page} pageCount={data.pageCount} onChange={onPage} label="공지" disabled={loading} />
          </div>
        </section>
      )}
    </LoadGuard>
  );
}

type View =
  | { kind: 'list' }
  | { kind: 'view'; notice: OperatorNoticeDto }
  | { kind: 'write' }
  | { kind: 'edit'; notice: OperatorNoticeDto };

/** 운영 › 공지: 목록 → 공지 보기 → 쓰기·고치기. 목록으로 돌아올 때마다 그 쪽을 새로 받는다. */
export function NoticesTab() {
  const [view, setView] = useState<View>({ kind: 'list' });
  const [page, setPage] = useState(1);
  const toList = (): void => setView({ kind: 'list' });

  if (view.kind === 'view') {
    return (
      <NoticeView
        notice={view.notice}
        onClose={toList}
        onEdit={() => setView({ kind: 'edit', notice: view.notice })}
        onChanged={(notice) => setView({ kind: 'view', notice })}
        onRemoved={toList}
      />
    );
  }
  if (view.kind === 'write') {
    return (
      <NoticeForm
        onClose={toList}
        onSaved={() => {
          // 새 공지는 목록 맨 위에 올라온다.
          setPage(1);
          toList();
        }}
      />
    );
  }
  if (view.kind === 'edit') {
    return (
      <NoticeForm
        current={view.notice}
        onClose={() => setView({ kind: 'view', notice: view.notice })}
        onSaved={(notice) => setView({ kind: 'view', notice })}
      />
    );
  }
  return (
    <NoticeList page={page} onPage={setPage} onOpen={(notice) => setView({ kind: 'view', notice })} onWrite={() => setView({ kind: 'write' })} />
  );
}
