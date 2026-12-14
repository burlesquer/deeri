import type { ScheduleEntryDto, ScheduleMonthDto } from '@deeri/shared';
import { useEffect, useMemo, useRef, useState } from 'react';
import { yearOfMonth } from '../../../../common/rest-days';
import { useHolidays } from '../../../shared/hooks/useHolidays';
import { AlertMark } from '../../../shared/ui/AlertMark';
import { ConfirmDialog } from '../../../shared/ui/ConfirmDialog';
import { WEEKDAY_LABELS } from '../welfare/calendar';
import { kstToday, monthOf, shiftMonth } from '../welfare/dates';
import { LoadGuard, MonthNav } from '../welfare/parts';
import { DayEntries } from './DayEntries';
import { cellLabel, entriesOn, initialDay, monthSummary, scheduleCells, type ScheduleCell } from './schedule-calendar';
import { ScheduleForm } from './ScheduleForm';
import { useTeamSpaceLoad, useTeamSpaceRequest } from './team-space-context';

type ScheduleView = { kind: 'calendar' } | { kind: 'add' } | { kind: 'edit'; entry: ScheduleEntryDto };
const CALENDAR: ScheduleView = { kind: 'calendar' };

function DayCell({ cell, selected, onSelect }: { cell: ScheduleCell; selected: boolean; onSelect: (date: string) => void }) {
  return (
    <button
      type="button"
      className="cal-day"
      data-today={cell.isToday || undefined}
      data-rest={cell.rest.rest || undefined}
      aria-pressed={selected}
      aria-label={cellLabel(cell)}
      onClick={() => onSelect(cell.date)}
    >
      <span className="cal-day-number">{cell.day}</span>
      {cell.count > 0 && (
        <span className="cal-day-total space-day-total" aria-hidden="true">
          {cell.hasNew && <AlertMark label="새 일정" />}
          {cell.count}건
        </span>
      )}
    </button>
  );
}

/**
 * 새 일정의 기준 시각: 화면을 연 뒤 처음 받은 달의 seenAt. 화면이 보이는 동안은 바꾸지 않는다.
 * 기준을 받으면 서버에 "봤다"고 한 번 알린다(다음에 열 때의 기준이 되고, 펫 메뉴의 느낌표가 꺼진다).
 * 패널은 닫아도 숨겨질 뿐 화면이 그대로 남으므로, 숨겼다가 다시 열면 그때 새로 받은 자료로 기준을 다시 잡는다.
 */
function useSeenBaseline(data: ScheduleMonthDto | null): string | null {
  const [baseline, setBaseline] = useState<string | null>(null);
  /** 이번에 보이는 동안 기준을 잡았는가 */
  const based = useRef(false);
  /** 서버에 "봤다"고 알리는 데 성공했는가(또는 알리는 중인가). 실패하면 다음에 자료를 받을 때 다시 알린다. */
  const marked = useRef(false);
  useEffect(() => {
    const onVisibility = (): void => {
      if (document.visibilityState !== 'hidden') return;
      based.current = false;
      marked.current = false;
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);
  useEffect(() => {
    if (!data) return;
    if (!based.current) {
      based.current = true;
      setBaseline(data.seenAt);
    }
    if (marked.current) return;
    marked.current = true;
    void window.deeri.teamSpace.markScheduleSeen().then((result) => {
      if (!result.ok) marked.current = false;
    });
  }, [data]);
  return baseline;
}

/** 팀 일정: 달력(모든 날을 고를 수 있다), 고른 날의 일정, 내 일정 추가·수정·삭제 */
export function ScheduleScreen() {
  const today = kstToday();
  const [month, setMonth] = useState(() => monthOf(today));
  const [selected, setSelected] = useState(today);
  const [view, setView] = useState<ScheduleView>(CALENDAR);
  const [removing, setRemoving] = useState<ScheduleEntryDto | null>(null);
  const remover = useTeamSpaceRequest();
  const { data, loading, error, reload } = useTeamSpaceLoad(() => window.deeri.teamSpace.month({ month }), month);
  const baseline = useSeenBaseline(data);

  const entries = data?.month === month ? data.entries : [];
  // 공휴일을 받지 못했어도 달력은 그대로 뜨고 주말만 표시된다.
  const holidays = useHolidays([yearOfMonth(month)]);
  const weeks = useMemo(
    () => scheduleCells(month, entries, today, baseline, holidays),
    [month, entries, today, baseline, holidays],
  );
  const dayEntries = entriesOn(entries, selected);

  const moveMonth = (delta: -1 | 1): void => {
    const next = shiftMonth(month, delta);
    setMonth(next);
    setSelected(initialDay(next, today));
  };

  const remove = async (): Promise<void> => {
    if (!removing) return;
    const done = await remover.run(() => window.deeri.teamSpace.removeEntry({ id: removing.id }));
    if (!done) return;
    setRemoving(null);
    reload();
  };

  const closeForm = (): void => setView(CALENDAR);
  if (view.kind !== 'calendar') {
    const saved = (): void => {
      closeForm();
      reload();
    };
    return view.kind === 'add' ? (
      <ScheduleForm date={selected} onClose={closeForm} onSaved={saved} />
    ) : (
      <ScheduleForm date={selected} current={view.entry} onClose={closeForm} onSaved={saved} />
    );
  }

  return (
    <div className="stack stack-tight">
      <MonthNav month={month} canPrev canNext onChange={moveMonth}>
        {data && monthSummary(entries, baseline)}
      </MonthNav>
      <LoadGuard empty={data === null} loading={loading} error={error} onRetry={reload}>
        <div className="cal" role="group" aria-label="달력">
          {WEEKDAY_LABELS.map((weekday) => (
            <span className="cal-weekday" key={weekday} aria-hidden="true">
              {weekday}
            </span>
          ))}
          {weeks.flatMap((week, weekIndex) =>
            week.map((cell, dayIndex) =>
              cell ? (
                <DayCell key={cell.date} cell={cell} selected={cell.date === selected} onSelect={setSelected} />
              ) : (
                <span className="cal-blank" key={`blank-${weekIndex}-${dayIndex}`} />
              ),
            ),
          )}
        </div>
        <DayEntries
          date={selected}
          holiday={holidays.get(selected) ?? null}
          entries={dayEntries}
          baseline={baseline}
          busy={remover.busy}
          onEdit={(entry) => setView({ kind: 'edit', entry })}
          onRemove={setRemoving}
          onAdd={() => setView({ kind: 'add' })}
        />
      </LoadGuard>
      <ConfirmDialog
        open={removing !== null}
        title="일정 삭제"
        message={removing ? `「${removing.title}」 일정을 지웁니다.` : ''}
        confirmLabel="삭제"
        busy={remover.busy}
        error={remover.error?.message ?? null}
        onConfirm={() => void remove()}
        onCancel={() => {
          remover.clearError();
          setRemoving(null);
        }}
      />
    </div>
  );
}
