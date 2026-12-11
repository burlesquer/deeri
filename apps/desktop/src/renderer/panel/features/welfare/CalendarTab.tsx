import { useEffect, useMemo, useState } from 'react';
import { paginate } from '../../../shared/paginate';
import { ListHead } from '../../../shared/ui/ListHead';
import { Pager } from '../../../shared/ui/Pager';
import { calendarCells, initialSelection, WEEKDAY_LABELS, type CalendarCell } from './calendar';
import { dottedDate, kstToday, monthOf, shiftMonth } from './dates';
import { DAY_ITEMS_PAGE_SIZE } from './labels';
import { compactAmount, formatWon } from './money';
import { LoadGuard, MonthNav, TransactionList } from './parts';
import { useWelfareLoad } from './welfare-context';

const FIRST_PAGE = 1;

interface DayCellProps {
  cell: CalendarCell;
  selected: boolean;
  onSelect: (date: string) => void;
}

function DayCell({ cell, selected, onSelect }: DayCellProps) {
  const used = cell.total !== null;
  const label = `${cell.day}일${cell.isToday ? ' 오늘' : ''}${used ? `, ${formatWon(cell.total ?? 0)} 사용` : ''}`;
  return (
    <button
      type="button"
      className="cal-day"
      data-today={cell.isToday || undefined}
      data-used={used || undefined}
      aria-pressed={selected}
      aria-label={label}
      // 아직 오지 않은 날은 눌리지 않는다.
      disabled={cell.isFuture}
      onClick={() => onSelect(cell.date)}
    >
      <span className="cal-day-number">{cell.day}</span>
      {used && <span className="cal-day-total">{compactAmount(cell.total ?? 0)}</span>}
    </button>
  );
}

/** 캘린더: 쓴 날을 표시하고, 날을 누르면 그날의 내역을 아래에 보여 준다. */
export function CalendarTab() {
  const today = kstToday();
  const [month, setMonth] = useState(() => monthOf(today));
  const [selected, setSelected] = useState<string | null>(null);
  const [page, setPage] = useState(FIRST_PAGE);
  const { data, loading, error, reload } = useWelfareLoad(() => window.deeri.welfare.calendar({ month }), month);

  // 달을 새로 받으면 그 달에서 볼 날을 다시 고른다. (같은 달을 다시 불러올 때는 고른 날을 둔다)
  useEffect(() => {
    if (!data) return;
    setSelected((current) => (current?.startsWith(data.month) ? current : initialSelection(data.month, data.days, today)));
    setPage(FIRST_PAGE);
  }, [data, today]);

  const weeks = useMemo(() => calendarCells(month, data?.days ?? [], today), [month, data, today]);
  const day = data?.days.find((entry) => entry.date === selected) ?? null;
  const paged = paginate(day?.items ?? [], page, DAY_ITEMS_PAGE_SIZE);

  const select = (date: string): void => {
    setSelected(date);
    setPage(FIRST_PAGE);
  };

  return (
    <div className="stack stack-tight">
      {/* 이전/다음은 서버가 알려 준 범위(작년 1월 ~ 이번 달)를 따른다. 받기 전에는 넘기지 않는다. */}
      <MonthNav
        month={month}
        canPrev={data?.hasPrev ?? false}
        canNext={data?.hasNext ?? false}
        onChange={(delta) => setMonth(shiftMonth(month, delta))}
      >
        {data && `합계 ${formatWon(data.total)}`}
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
                <DayCell key={cell.date} cell={cell} selected={cell.date === selected} onSelect={select} />
              ) : (
                <span className="cal-blank" key={`blank-${weekIndex}-${dayIndex}`} />
              ),
            ),
          )}
        </div>
        <section className="welfare-list" aria-label="고른 날의 내역">
          <ListHead title={selected ? `${dottedDate(selected)} · ${formatWon(day?.total ?? 0)}` : '날짜를 골라 주세요'} live>
            <Pager page={paged.page} pageCount={paged.pageCount} onChange={setPage} label="고른 날의 내역" />
          </ListHead>
          <TransactionList
            items={paged.items}
            rows={DAY_ITEMS_PAGE_SIZE}
            paged={paged.pageCount > 1}
            emptyText={selected ? '이날은 쓴 내역이 없습니다.' : '달력에서 날짜를 누르면 내역이 보입니다.'}
          />
        </section>
      </LoadGuard>
    </div>
  );
}
