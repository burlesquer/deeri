import { WEEKLY_REPORT_LIMITS, type UserDto, type WeeklyReportEntryDto, type WeeklyReportMineDto } from '@deeri/shared';
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { memberLabel } from '../../../../common/team-info';
import { paginate } from '../../../shared/paginate';
import { AlertMark } from '../../../shared/ui/AlertMark';
import { Button } from '../../../shared/ui/Button';
import { ConfirmDialog } from '../../../shared/ui/ConfirmDialog';
import { ListHead } from '../../../shared/ui/ListHead';
import { Pager } from '../../../shared/ui/Pager';
import { LoadGuard } from '../welfare/parts';
import { DEADLINE_TICK_MS } from '../welfare/sign-deadline';
import { useNow } from '../welfare/useNow';
import { EntryDetailDialog } from './EntryDetailDialog';
import { EntryEditor } from './EntryEditor';
import { entryMeta } from './entry-rows';
import { ImportDialog } from './ImportDialog';
import { SignedViewer, SignViewer } from './SignViewer';
import { useReportWeek, WeekNav } from './WeekNav';
import { useWeeklyLoad, useWeeklyRequest } from './weekly-context';
import { awaitedElsewhere, editWhy, isPastLocally, writeCard } from './write-card';
import '../collections/collections.css';
import '../welfare/welfare.css';
import './weekly-report.css';

const ENTRY_ROWS = 6;

/** 화면 위에 떠 있는 것 하나 */
type Open =
  | { kind: 'edit'; entry: WeeklyReportEntryDto | null }
  | { kind: 'remove'; entry: WeeklyReportEntryDto }
  | { kind: 'import' }
  | { kind: 'view'; entry: WeeklyReportEntryDto }
  | { kind: 'sign' }
  | { kind: 'signed' };

interface EntryListProps {
  mine: WeeklyReportMineDto;
  onOpen: (open: Open) => void;
}

/**
 * 내 업무 목록. 고칠 수 있는 주면 수정·삭제 버튼이, 아니면 줄을 눌러 내용을 본다.
 * 「지난주 불러오기」「업무 추가」는 늘 보이고, 고칠 수 없는 주에는 꺼져서 까닭을 말한다.
 */
function EntryList({ mine, onOpen }: EntryListProps) {
  const [page, setPage] = useState(1);
  const { entries, editable } = mine;
  const paged = paginate(entries, page, ENTRY_ROWS);
  const why = editWhy(mine) ?? undefined;
  const importButton = (primary: boolean) => (
    <Button size="small" variant={primary ? 'primary' : 'default'} disabled={!editable} why={why} onClick={() => onOpen({ kind: 'import' })}>
      지난주 불러오기
    </Button>
  );
  const addButton = (
    <Button size="small" disabled={!editable} why={why} onClick={() => onOpen({ kind: 'edit', entry: null })}>
      업무 추가
    </Button>
  );

  return (
    <section className="welfare-list" aria-label="내 업무">
      <ListHead title={entries.length === 0 ? '내 업무' : `내 업무 ${entries.length}건`}>
        <Pager page={paged.page} pageCount={paged.pageCount} onChange={setPage} label="내 업무" />
      </ListHead>
      {entries.length === 0 ? (
        <div className="weekly-empty">
          <p className="welfare-small">아직 적은 업무가 없습니다.</p>
          <div className="row">
            {importButton(true)}
            {addButton}
          </div>
        </div>
      ) : (
        <ul className="weekly-rows" data-paged={paged.pageCount > 1 || undefined} style={{ '--page-rows': ENTRY_ROWS } as CSSProperties}>
          {paged.items.map((entry) => (
            <EntryRow key={entry.id} entry={entry} editable={editable} onOpen={onOpen} />
          ))}
        </ul>
      )}
      {entries.length > 0 && (
        <div className="weekly-list-foot">
          {importButton(false)}
          {addButton}
        </div>
      )}
    </section>
  );
}

interface EntryRowProps {
  entry: WeeklyReportEntryDto;
  editable: boolean;
  onOpen: (open: Open) => void;
}

function EntryRow({ entry, editable, onOpen }: EntryRowProps) {
  const text = (
    <span className="weekly-row-text">
      <span className="weekly-row-name">{entry.projectName}</span>
      <span className="weekly-row-meta">{entryMeta(entry).join(' · ')}</span>
    </span>
  );
  if (!editable) {
    return (
      <li>
        <button type="button" className="weekly-row weekly-row-open" aria-haspopup="dialog" onClick={() => onOpen({ kind: 'view', entry })}>
          {text}
        </button>
      </li>
    );
  }
  return (
    <li className="weekly-row">
      {text}
      <Button size="small" aria-label={`${entry.projectName} 수정`} onClick={() => onOpen({ kind: 'edit', entry })}>
        수정
      </Button>
      <Button size="small" aria-label={`${entry.projectName} 삭제`} onClick={() => onOpen({ kind: 'remove', entry })}>
        삭제
      </Button>
    </li>
  );
}

/** 작성: 내 업무를 적고 서명해서 제출한다. 마감된 주는 보기만 하고, 관리자가 다시 연 지난주는 고치고 서명할 수 있다. */
export function WriteScreen({ user }: { user: UserDto }) {
  const week = useReportWeek();
  const { data, loading, error, reload, setData } = useWeeklyLoad(
    () => window.deeri.weeklyReport.mine({ week: week.query }),
    week.weekStart,
  );
  const [open, setOpen] = useState<Open | null>(null);
  const close = useCallback(() => setOpen(null), []);
  const removing = useWeeklyRequest();

  // 열 때 한 번만: 서명을 기다리는 주가 따로 있으면 그 주부터 보인다(복후비의 캡처 탭과 같다). 그 뒤로는 넘기는 대로 둔다.
  const [settled, setSettled] = useState(false);
  const elsewhere = !settled && data ? awaitedElsewhere(data) : null;
  const latestGo = useRef(week.go);
  latestGo.current = week.go;
  useEffect(() => {
    if (settled || data === null) return;
    setSettled(true);
    if (elsewhere !== null) latestGo.current(elsewhere);
  }, [settled, data, elsewhere]);

  const collection = data?.week.collection ?? null;
  const now = useNow(DEADLINE_TICK_MS, data?.editable === true && collection !== null);
  // 화면이 서버보다 먼저 기한을 넘겼다: 펫 메뉴와 이 화면을 새로 맞춘다(그 방송을 받아 이 화면도 다시 불러온다).
  const passed = data !== null && isPastLocally(data, now);
  useEffect(() => {
    if (passed) window.deeri.weeklyReport.notifyChanged();
  }, [passed]);

  const apply = (mine: WeeklyReportMineDto): void => {
    setData(mine);
    close();
  };
  const remove = async (entry: WeeklyReportEntryDto): Promise<void> => {
    const updated = await removing.run(() => window.deeri.weeklyReport.removeEntry({ id: entry.id }));
    if (updated) apply(updated);
  };
  const cancelRemove = (): void => {
    removing.clearError();
    close();
  };

  const card = data ? writeCard({ ...data, entryCount: data.entries.length }, now) : null;
  const byline = [user.team?.name, memberLabel(user)].filter(Boolean).join(' · ');

  return (
    <>
      <WeekNav week={week} />
      <LoadGuard empty={data === null || elsewhere !== null} loading={loading || elsewhere !== null} error={error} onRetry={reload}>
        {data && card && elsewhere === null && (
          <>
            <section className="welfare-card" aria-label="제출">
              <p className="capture-state" role="status">
                {card.status === 'pending' && <AlertMark label="서명 필요" />}
                {card.status === 'signed' && <span className="capture-mark" aria-hidden="true">OK</span>}
                {card.lead}
              </p>
              <p className="welfare-small weekly-prewrap">{card.notes.join('\n')}</p>
              <div className="row row-end">
                <Button
                  variant={card.status === 'pending' ? 'primary' : 'default'}
                  disabled={card.buttonWhy !== null}
                  why={card.buttonWhy ?? undefined}
                  onClick={() => setOpen({ kind: card.status === 'pending' ? 'sign' : 'signed' })}
                >
                  {card.button}
                </Button>
              </div>
            </section>
            <EntryList key={week.weekStart} mine={data} onOpen={setOpen} />
            {open?.kind === 'edit' && <EntryEditor mine={data} entry={open.entry} onSaved={apply} onClose={close} />}
            {open?.kind === 'view' && <EntryDetailDialog entry={open.entry} title={open.entry.projectName} onClose={close} />}
            {open?.kind === 'import' && <ImportDialog week={data.week.weekStart} onImported={apply} onClose={close} />}
            {open?.kind === 'sign' && <SignViewer mine={data} byline={byline} onSigned={setData} onStale={reload} onClose={close} />}
            {open?.kind === 'signed' && (
              <SignedViewer weekStart={data.week.weekStart} week={week.query} byline={byline} onGone={reload} onClose={close} />
            )}
            <ConfirmDialog
              open={open?.kind === 'remove'}
              title="업무 삭제"
              message={open?.kind === 'remove' ? `「${open.entry.projectName}」 업무를 삭제할까요? 되돌릴 수 없습니다.` : undefined}
              confirmLabel="삭제"
              busy={removing.busy}
              error={removing.error?.message}
              onConfirm={() => open?.kind === 'remove' && void remove(open.entry)}
              onCancel={cancelRemove}
            />
          </>
        )}
      </LoadGuard>
    </>
  );
}
