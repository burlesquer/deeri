import { useEffect, useMemo, useState } from 'react';
import { yearOfMonth } from '../../../../common/rest-days';
import { dayHeading } from '../../../shared/calendar/month-grid';
import { MonthCalendar } from '../../../shared/calendar/MonthCalendar';
import { useHolidays } from '../../../shared/hooks/useHolidays';
import { paginate } from '../../../shared/paginate';
import { ListHead } from '../../../shared/ui/ListHead';
import { Pager } from '../../../shared/ui/Pager';
import { initialSelection, spendMark } from './calendar';
import { kstToday, monthOf, shiftMonth } from './dates';
import { DAY_ITEMS_PAGE_SIZE } from './labels';
import { formatWon } from './money';
import { LoadGuard, MonthNav, TransactionList } from './parts';
import { useWelfareLoad } from './welfare-context';

const FIRST_PAGE = 1;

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

  const totals = useMemo(() => new Map((data?.days ?? []).map((entry) => [entry.date, entry.total])), [data]);
  // 공휴일을 받지 못했어도 달력은 그대로 뜨고 주말만 표시된다.
  const holidays = useHolidays([yearOfMonth(month)]);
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
        <MonthCalendar
          month={month}
          today={today}
          holidays={holidays}
          selected={selected}
          onSelect={select}
          markOf={(date) => spendMark(totals.get(date) ?? null)}
          lockFuture
        />
        <section className="welfare-list" aria-label="고른 날의 내역">
          <ListHead
            title={
              selected
                ? dayHeading(selected, holidays.get(selected) ?? null, formatWon(day?.total ?? 0))
                : '날짜를 골라 주세요'
            }
            live
          >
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
