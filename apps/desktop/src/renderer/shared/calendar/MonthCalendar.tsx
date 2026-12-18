import { useMemo, type CSSProperties } from 'react';
import type { HolidayMap } from '../../../common/rest-days';
import { AlertMark } from '../ui/AlertMark';
import { CAL_DAY_HEIGHT_PX, cellLabel, monthCells, WEEKDAY_LABELS, type MonthCell } from './month-grid';
import './calendar.css';

const GRID_STYLE = { '--cal-day-height': `${CAL_DAY_HEIGHT_PX}px` } as CSSProperties;

/** 화면이 한 날에 적는 것. 달력은 이 글자가 무엇을 뜻하는지 모른다. */
export interface DayMark {
  /** 칸 아래쪽의 짧은 글 (예: 12,300 / 2명 / 3건) */
  text: string;
  /** 화면 낭독기에 읽어 줄 말 (예: 12,300원 사용) */
  label: string;
  /** 오른쪽 위 모서리 표시 */
  corner?: 'filled' | 'dashed' | null;
  /** 있으면 글 앞에 느낌표를 붙인다. 값은 그 뜻 */
  alert?: string | null;
}

export interface MonthCalendarProps {
  /** 'YYYY-MM' */
  month: string;
  today: string;
  holidays: HolidayMap;
  selected: string | null;
  onSelect: (date: string) => void;
  /** 그날 칸에 적을 것. 없으면 null. 부르는 화면이 자기 자료로만 만든다. */
  markOf: (date: string) => DayMark | null;
  /** 켜면 아직 오지 않은 날을 누를 수 없다. */
  lockFuture?: boolean;
}

interface DayCellProps {
  cell: MonthCell;
  mark: DayMark | null;
  selected: boolean;
  locked: boolean;
  onSelect: (date: string) => void;
}

function DayCell({ cell, mark, selected, locked, onSelect }: DayCellProps) {
  return (
    <button
      type="button"
      className="cal-day"
      data-rest={cell.rest.rest || undefined}
      data-corner={mark?.corner ?? undefined}
      aria-pressed={selected}
      aria-label={cellLabel(cell, mark?.label ?? null)}
      disabled={locked}
      onClick={() => onSelect(cell.date)}
    >
      <span className="cal-day-head">
        <span className="cal-day-number">{cell.day}</span>
        {cell.isToday && <span>오늘</span>}
      </span>
      {mark && (
        <span className="cal-day-mark" aria-hidden="true">
          {mark.alert && <AlertMark label={mark.alert} />}
          {mark.text}
        </span>
      )}
    </button>
  );
}

/**
 * 한 달 달력의 틀. 복후비 캘린더, 연차 현황, 팀 일정이 함께 쓴다.
 * 날짜, 오늘, 쉬는 날, 고른 날만 그린다. 자료를 불러오거나 기억하지 않으므로 화면끼리 내용이 섞일 수 없다.
 */
export function MonthCalendar({ month, today, holidays, selected, onSelect, markOf, lockFuture = false }: MonthCalendarProps) {
  const weeks = useMemo(() => monthCells(month, today, holidays), [month, today, holidays]);
  return (
    <div className="cal" role="group" aria-label="달력" style={GRID_STYLE}>
      {WEEKDAY_LABELS.map((weekday) => (
        <span className="cal-weekday" key={weekday} aria-hidden="true">
          {weekday}
        </span>
      ))}
      {weeks.flatMap((week, weekIndex) =>
        week.map((cell, dayIndex) =>
          cell ? (
            <DayCell
              key={cell.date}
              cell={cell}
              mark={markOf(cell.date)}
              selected={cell.date === selected}
              locked={lockFuture && cell.isFuture}
              onSelect={onSelect}
            />
          ) : (
            <span className="cal-blank" key={`blank-${weekIndex}-${dayIndex}`} />
          ),
        ),
      )}
    </div>
  );
}
