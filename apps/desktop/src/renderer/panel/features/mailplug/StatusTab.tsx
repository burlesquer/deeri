import { useMemo, useRef, useState } from 'react';
import type { MailplugAnnual, MailplugLeave } from '../../../../common/mailplug';
import {
  annualBar,
  formatAmount,
  leaveDays,
  leaveLabel,
  leavesOn,
  STATE_LABELS,
} from '../../../../common/mailplug-leave';
import { yearOfMonth } from '../../../../common/rest-days';
import { dayHeading } from '../../../shared/calendar/month-grid';
import { MonthCalendar } from '../../../shared/calendar/MonthCalendar';
import { useHolidays } from '../../../shared/hooks/useHolidays';
import { paginate } from '../../../shared/paginate';
import { Button } from '../../../shared/ui/Button';
import { ListHead } from '../../../shared/ui/ListHead';
import { Notice } from '../../../shared/ui/Notice';
import { Pager } from '../../../shared/ui/Pager';
import type { Navigate } from '../../router';
import { dottedDate, kstDateTime, kstToday, monthOf, shiftMonth } from '../welfare/dates';
import { LoadGuard, MonthNav } from '../welfare/parts';
import { dayRows, leaveCount, leaveMark, monthInReach, timeOf } from './leave-view';
import { useMailplugLoad } from './useMailplug';

const FIRST_PAGE = 1;
const ROW_HEIGHT_PX = 32;
/** 줄 사이의 선 1px씩과 위아래 테두리 */
const rowsMinHeight = (rows: number): number => rows * ROW_HEIGHT_PX + (rows - 1) + 6;

function AnnualHero({ annual }: { annual: MailplugAnnual | null }) {
  if (!annual) {
    return (
      <section className="mp-hero mp-hero-low" aria-label="내 연차">
        <div className="mp-hero-head">
          <p className="mp-hero-amount">-</p>
          <div className="mp-hero-detail mp-small">
            <p>남은 연차</p>
            <p>메일플러그에 연차 정보가 없습니다.</p>
          </div>
        </div>
      </section>
    );
  }
  const bar = annualBar(annual);
  const cells = [
    ...Array.from({ length: bar.used }, () => 'used'),
    ...Array.from({ length: bar.wait }, () => 'wait'),
    ...Array.from({ length: bar.rest }, () => 'rest'),
  ];
  // 기간의 끝은 다음 해의 첫날로 온다: 하루 앞당겨 보여 준다.
  const lastDay = new Date(Date.parse(`${annual.to}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  return (
    <section className="mp-hero mp-hero-low" aria-label="내 연차">
      <div className="mp-hero-head">
        <p className="mp-hero-amount">{formatAmount(annual.remainSec)}</p>
        <div className="mp-hero-detail mp-small">
          <p>
            남은 연차 · {dottedDate(annual.from)} ~ {dottedDate(lastDay)}
          </p>
          <p>
            총 {formatAmount(annual.totalSec)} · 사용 {formatAmount(annual.usedSec)}
            {annual.waitSec > 0 && ` · 결재 대기 ${formatAmount(annual.waitSec)}`}
          </p>
        </div>
      </div>
      <div className="mp-bar" aria-hidden="true">
        {cells.map((fill, index) => (
          <span className="mp-bar-cell" data-fill={fill} key={index} />
        ))}
      </div>
    </section>
  );
}

function LeaveRow({ leave }: { leave: MailplugLeave }) {
  return (
    <li className="mp-row">
      {leave.mine && <span className="mp-me">나</span>}
      <span className="mp-row-main">{[leave.name, leave.mine ? '' : leave.position].filter(Boolean).join(' ')}</span>
      <span className="mp-row-side">{leaveLabel(leave.form, leave.kind)}</span>
      <span className="mp-state" data-state={leave.state}>
        {STATE_LABELS[leave.state]}
      </span>
    </li>
  );
}

/** 현황: 남은 연차, 팀 달력(내 휴가 표시), 고른 날에 쉬는 사람들 */
export function StatusTab({ navigate }: { navigate: Navigate }) {
  const today = kstToday();
  const thisMonth = monthOf(today);
  const [month, setMonth] = useState(thisMonth);
  const [selected, setSelected] = useState<string | null>(today);
  const [page, setPage] = useState(FIRST_PAGE);
  // 새로 고침을 누른 다음 한 번만 강제로 받는다.
  const forceNext = useRef(false);
  const { data, loading, error, reload } = useMailplugLoad(
    navigate,
    () => {
      const force = forceNext.current;
      forceNext.current = false;
      return window.deeri.mailplug.status({ month, force });
    },
    month,
  );
  const refresh = (): void => {
    forceNext.current = true;
    reload();
  };

  const days = useMemo(() => leaveDays(data?.leaves ?? [], month), [data, month]);
  // 공휴일을 받지 못했어도 달력은 그대로 뜨고 주말만 표시된다.
  const holidays = useHolidays([yearOfMonth(month)]);
  const dayLeaves = selected && data ? leavesOn(data.leaves, selected) : [];
  const rows = dayRows(data?.problem ?? null);
  const paged = paginate(dayLeaves, page, rows);

  const changeMonth = (delta: -1 | 1): void => {
    const next = shiftMonth(month, delta);
    setMonth(next);
    setSelected(next === thisMonth ? today : null);
    setPage(FIRST_PAGE);
  };
  const select = (date: string): void => {
    setSelected(date);
    setPage(FIRST_PAGE);
  };

  const head = selected
    ? dayHeading(selected, holidays.get(selected) ?? null, leaveCount(data?.department ?? '', dayLeaves.length))
    : '날짜를 골라 주세요';

  return (
    <div className="stack stack-tight">
      <AnnualHero annual={data?.annual ?? null} />
      <MonthNav
        month={month}
        canPrev={monthInReach(shiftMonth(month, -1), thisMonth)}
        canNext={monthInReach(shiftMonth(month, 1), thisMonth)}
        onChange={changeMonth}
      >
        {data && <span className="mp-checked">{data.refreshing ? '새로 받는 중' : `${timeOf(kstDateTime(data.fetchedAt))} 확인`}</span>}
        <Button size="small" disabled={loading || data?.refreshing === true} onClick={refresh}>
          새로 고침
        </Button>
      </MonthNav>
      <LoadGuard empty={data === null} loading={loading} error={error} onRetry={reload}>
        {data?.problem && <Notice tone="error">{data.problem}</Notice>}
        <MonthCalendar
          month={month}
          today={today}
          holidays={holidays}
          selected={selected}
          onSelect={select}
          markOf={(date) => leaveMark(days.get(date) ?? null)}
        />
        <p className="mp-legend">
          <span>
            <i className="mp-lg" />
            내 휴가(승인)
          </span>
          <span>
            <i className="mp-lg mp-lg-wait" />
            내 휴가(결재 대기)
          </span>
          <span>숫자 = 쉬는 팀원 수</span>
        </p>
        <section className="stack stack-tight" aria-label="고른 날의 휴가">
          <ListHead title={head} live>
            <Pager page={paged.page} pageCount={paged.pageCount} onChange={setPage} label="고른 날의 휴가" />
          </ListHead>
          {paged.items.length > 0 ? (
            <ul className="mp-rows" style={{ minHeight: rowsMinHeight(rows) }}>
              {paged.items.map((leave) => (
                <LeaveRow key={leave.id} leave={leave} />
              ))}
            </ul>
          ) : (
            <p className="mp-rows mp-rows-empty" style={{ minHeight: rowsMinHeight(rows) }}>
              {selected ? '이날은 쉬는 사람이 없습니다.' : '달력에서 날짜를 누르면 쉬는 사람이 보입니다.'}
            </p>
          )}
        </section>
      </LoadGuard>
    </div>
  );
}
