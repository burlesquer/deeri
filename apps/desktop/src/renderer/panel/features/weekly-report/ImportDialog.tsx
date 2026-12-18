import { WEEKLY_REPORT_LIMITS, type WeeklyReportEntryDto, type WeeklyReportMineDto } from '@deeri/shared';
import { useState } from 'react';
import { paginate } from '../../../shared/paginate';
import { ConfirmDialog } from '../../../shared/ui/ConfirmDialog';
import { ListHead } from '../../../shared/ui/ListHead';
import { Pager } from '../../../shared/ui/Pager';
import { LoadGuard } from '../welfare/parts';
import { summaryLine } from './entry-rows';
import { weekLabel } from './week';
import { useWeeklyLoad, useWeeklyRequest } from './weekly-context';

type Source = 'next' | 'now';
const IMPORT_ROWS = 5;
const IMPORT_NOTE = '고른 업무를 더합니다.\n이미 적은 업무는 지워지지 않습니다.';
const SOURCES: readonly { value: Source; label: string }[] = [
  { value: 'next', label: '지난주에 적은 「다음 주 할 일」' },
  { value: 'now', label: '지난주에 적은 「이번 주 한 일」' },
];

export interface ImportDialogProps {
  /** 업무를 더할 주 */
  week: string;
  onImported: (mine: WeeklyReportMineDto) => void;
  onClose: () => void;
}

/** 지난주 불러오기: 업무를 고르고, 지난주의 어느 글을 이번 주 칸에 넣을지 정한다. */
export function ImportDialog({ week, onImported, onClose }: ImportDialogProps) {
  const { data, loading, error, reload } = useWeeklyLoad(() => window.deeri.weeklyReport.previous({ week }));
  const [source, setSource] = useState<Source>('next');
  /** 뺀 업무들. 처음에는 모두 고른 상태다. */
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(new Set());
  const [page, setPage] = useState(1);
  const importing = useWeeklyRequest();

  const entries = data?.entries ?? [];
  const usable = (entry: WeeklyReportEntryDto): boolean => entry[source].trim() !== '';
  const chosen = entries.filter((entry) => usable(entry) && !excluded.has(entry.id));
  const paged = paginate(entries, page, IMPORT_ROWS);

  const toggle = (id: string): void =>
    setExcluded((current) => new Set(current.has(id) ? [...current].filter((item) => item !== id) : [...current, id]));

  const run = async (): Promise<void> => {
    const updated = await importing.run(() =>
      window.deeri.weeklyReport.importEntries({ week, entryIds: chosen.map((entry) => entry.id), source }),
    );
    if (updated) onImported(updated);
  };

  return (
    <ConfirmDialog
      open
      title="지난주 불러오기"
      confirmLabel="불러오기"
      busy={importing.busy}
      confirmDisabled={chosen.length === 0}
      error={importing.error?.message}
      onConfirm={() => void run()}
      onCancel={onClose}
    >
      <LoadGuard empty={data === null} loading={loading} error={error} onRetry={reload}>
        {entries.length === 0 ? (
          <p className="welfare-small">불러올 지난 업무가 없습니다.</p>
        ) : (
          <div className="stack stack-tight">
            <ListHead title={data?.weekStart ? weekLabel(data.weekStart) : '지난 업무'}>
              <Pager page={paged.page} pageCount={paged.pageCount} onChange={setPage} label="지난 업무" />
            </ListHead>
            <ul className="weekly-checks">
              {paged.items.map((entry) => (
                <li key={entry.id}>
                  <label className="check-row">
                    <input
                      type="checkbox"
                      checked={usable(entry) && !excluded.has(entry.id)}
                      disabled={importing.busy || !usable(entry)}
                      onChange={() => toggle(entry.id)}
                    />
                    <span className="weekly-check-text">
                      <span>{entry.projectName}</span>
                      <span className="welfare-small">
                        {usable(entry) ? summaryLine({ now: entry[source], next: '' }) : '적은 내용이 없습니다'}
                      </span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
            <fieldset className="weekly-radios" disabled={importing.busy}>
              <legend className="field-label">「이번 주 한 일」 칸에 넣을 내용</legend>
              {SOURCES.map(({ value, label }) => (
                <label key={value} className="check-row">
                  <input type="radio" name="import-source" checked={source === value} onChange={() => setSource(value)} />
                  <span>{label}</span>
                </label>
              ))}
            </fieldset>
            <p className="welfare-small weekly-prewrap">{IMPORT_NOTE}</p>
          </div>
        )}
      </LoadGuard>
    </ConfirmDialog>
  );
}
