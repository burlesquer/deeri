import { useState } from 'react';
import type { MailplugDoc } from '../../../../common/mailplug';
import { periodLabel, STATE_LABELS } from '../../../../common/mailplug-leave';
import { paginate } from '../../../shared/paginate';
import { Button } from '../../../shared/ui/Button';
import { ConfirmDialog } from '../../../shared/ui/ConfirmDialog';
import { ListHead } from '../../../shared/ui/ListHead';
import { Notice } from '../../../shared/ui/Notice';
import { Pager } from '../../../shared/ui/Pager';
import type { Navigate } from '../../router';
import { LoadGuard } from '../welfare/parts';
import { LeaveForm } from './LeaveForm';
import { DOC_FILTER_LABELS, DOC_FILTERS, docCount, docSummary, filterDocs, type DocFilter } from './leave-view';
import { useMailplugLoad, useMailplugRequest } from './useMailplug';

const FIRST_PAGE = 1;
const DOC_ROWS = 5;
const DOC_HEIGHT_PX = 54;
const DOCS_MIN_HEIGHT_PX = DOC_ROWS * DOC_HEIGHT_PX + (DOC_ROWS - 1) + 6;
const WITHDRAW_NOTE = '철회는 결재 대기 문서만 할 수 있습니다. 철회한 문서는 메일플러그에서 바로 지워집니다.';
const APPLIED_NOTICE = '신청했습니다.';
const WITHDRAWN_NOTICE = '철회했습니다.';

interface DocRowProps {
  doc: MailplugDoc;
  onWithdraw: (doc: MailplugDoc) => void;
}

function DocRow({ doc, onWithdraw }: DocRowProps) {
  return (
    <li className="mp-doc">
      <span className="mp-state" data-state={doc.state}>
        {STATE_LABELS[doc.state]}
      </span>
      <div className="mp-doc-text">
        <p>{periodLabel(doc.from, doc.to)}</p>
        <p className="mp-small" title={doc.reason || undefined}>
          {docSummary(doc)}
        </p>
      </div>
      {doc.state === 'wait' && (
        <Button size="small" onClick={() => onWithdraw(doc)}>
          철회
        </Button>
      )}
    </li>
  );
}

/** 신청: 내 신청 목록(철회 포함)과 새 신청 */
export function ApplyTab({ navigate }: { navigate: Navigate }) {
  const { data, loading, error, reload } = useMailplugLoad(navigate, () => window.deeri.mailplug.docs({}), 'docs');
  const [writing, setWriting] = useState(false);
  const [filter, setFilter] = useState<DocFilter>('all');
  const [page, setPage] = useState(FIRST_PAGE);
  const [target, setTarget] = useState<MailplugDoc | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const withdrawing = useMailplugRequest(navigate);

  if (writing) {
    return (
      <LeaveForm
        navigate={navigate}
        annual={data?.annual ?? null}
        forms={data?.forms ?? []}
        onClose={() => setWriting(false)}
        onDone={() => {
          setWriting(false);
          setFilter('all');
          setPage(FIRST_PAGE);
          setDone(APPLIED_NOTICE);
          reload();
        }}
      />
    );
  }

  const docs = data?.docs ?? [];
  const paged = paginate(filterDocs(docs, filter), page, DOC_ROWS);

  const withdraw = async (): Promise<void> => {
    if (!target) return;
    const result = await withdrawing.run(() => window.deeri.mailplug.withdraw({ id: target.id }));
    if (!result) return;
    setTarget(null);
    setDone(WITHDRAWN_NOTICE);
    reload();
  };

  return (
    <div className="stack stack-tight">
      <div className="mp-toolbar">
        <div className="mp-chips" role="group" aria-label="상태로 거르기">
          {DOC_FILTERS.map((entry) => (
            <button
              type="button"
              className="mp-chip"
              key={entry}
              data-on={entry === filter || undefined}
              aria-pressed={entry === filter}
              onClick={() => {
                setFilter(entry);
                setPage(FIRST_PAGE);
              }}
            >
              {DOC_FILTER_LABELS[entry]} {docCount(docs, entry)}
            </button>
          ))}
        </div>
        <Button
          size="small"
          variant="primary"
          disabled={data === null}
          onClick={() => {
            setDone(null);
            setWriting(true);
          }}
        >
          + 새 신청
        </Button>
      </div>
      <LoadGuard empty={data === null} loading={loading} error={error} onRetry={reload}>
        {done && <Notice>{done}</Notice>}
        {data?.problem && <Notice tone="error">{data.problem}</Notice>}
        <ListHead title={`내 신청 ${paged.pageCount > 1 || filter !== 'all' ? docCount(docs, filter) : docs.length}건`} live>
          <Pager page={paged.page} pageCount={paged.pageCount} onChange={setPage} label="내 신청" />
        </ListHead>
        {paged.items.length > 0 ? (
          <ul className="mp-rows" style={{ minHeight: DOCS_MIN_HEIGHT_PX }}>
            {paged.items.map((doc) => (
              <DocRow key={doc.id} doc={doc} onWithdraw={setTarget} />
            ))}
          </ul>
        ) : (
          <p className="mp-rows mp-rows-empty" style={{ minHeight: DOCS_MIN_HEIGHT_PX }}>
            {filter === 'all' ? '신청한 휴가가 없습니다.' : `${DOC_FILTER_LABELS[filter]} 문서가 없습니다.`}
          </p>
        )}
        <p className="mp-small">{WITHDRAW_NOTE}</p>
      </LoadGuard>
      <ConfirmDialog
        open={target !== null}
        title="신청을 철회할까요?"
        confirmLabel="철회"
        busy={withdrawing.busy}
        error={withdrawing.error?.message ?? null}
        onConfirm={() => void withdraw()}
        onCancel={() => {
          setTarget(null);
          withdrawing.clearError();
        }}
      >
        {target && (
          <ul className="verify-details-list welfare-small">
            <li>
              <span>
                {periodLabel(target.from, target.to)} · {docSummary(target)}
              </span>
            </li>
            <li>
              <span>철회한 문서는 메일플러그에서 바로 지워지고 되돌릴 수 없습니다.</span>
            </li>
          </ul>
        )}
      </ConfirmDialog>
    </div>
  );
}
