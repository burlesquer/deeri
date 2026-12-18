import { useState } from 'react';
import { yearOfMonth } from '../../../common/rest-days';
import { cellLabel, WEEKDAY_LABELS } from '../calendar/month-grid';
import { useHolidays } from '../hooks/useHolidays';
import { PixelIcon } from '../sprite/PixelIcon';
import { canShiftMonth, pickDays, shiftMonth, type DateRange, type PickDay } from './date-pick';
import { PickerGrid } from './PickerGrid';

const ARROW_SCALE = 1;

export interface DateListProps {
  /** 고른 날. 비었으면 '' */
  value: string;
  /** 펼칠 때 보일 날 */
  start: string;
  today: string;
  range: DateRange;
  onPick: (date: string) => void;
}

/** 한 달 달력에서 하루 고르기. 쉬는 날은 다른 달력처럼 숫자만 검은 바탕이다. */
export function DateList({ value, start, today, range, onPick }: DateListProps) {
  const [month, setMonth] = useState(() => start.slice(0, 7));
  const holidays = useHolidays([yearOfMonth(month)]);
  const days = pickDays({ month, today, holidays, range });
  const title = `${yearOfMonth(month)}년 ${Number(month.slice(5))}월`;

  const toCell = (day: PickDay) => ({
    key: day.date,
    label: cellLabel(day, null),
    content: (
      <span className="pick-day" data-rest={day.rest.rest || undefined} data-today={day.isToday || undefined}>
        {day.day}
      </span>
    ),
    selected: day.date === value,
    disabled: day.locked,
    onPick: () => onPick(day.date),
  });
  const arrow = (delta: -1 | 1) => {
    const canShift = canShiftMonth(month, delta, range);
    // disabled로 잠그면 끝 달에 닿는 순간 키보드 초점을 잃는다.
    return (
      <button
        type="button"
        className="pager-btn"
        aria-label={delta < 0 ? '이전 달' : '다음 달'}
        aria-disabled={!canShift}
        onClick={() => canShift && setMonth(shiftMonth(month, delta))}
      >
        <PixelIcon name={delta < 0 ? 'prev' : 'next'} scale={ARROW_SCALE} />
      </button>
    );
  };

  return (
    <>
      <div className="pick-month">
        {arrow(-1)}
        <span className="pick-month-title" aria-live="polite">
          {title}
        </span>
        {arrow(1)}
      </div>
      <div className="pick-weekdays" aria-hidden="true">
        {WEEKDAY_LABELS.map((weekday) => (
          <span key={weekday}>{weekday}</span>
        ))}
      </div>
      <PickerGrid label={title} columns={WEEKDAY_LABELS.length} cells={days.map((day) => day && toCell(day))} />
    </>
  );
}
