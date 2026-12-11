import type { WelfareCalendarDayDto } from '@deeri/shared';

/** 달력 격자. (순수 계산) 한 주는 일요일부터 토요일까지다. */
export const WEEKDAY_LABELS = ['일', '월', '화', '수', '목', '금', '토'] as const;
const DAYS_IN_WEEK = 7;

const pad = (value: number): string => String(value).padStart(2, '0');

/** 그 달의 주별 날짜 표. 달에 속하지 않는 칸은 null. (예: 2026-12 → [[null, null, 1, 2, 3, 4, 5], ...]) */
export function monthWeeks(month: string): readonly (readonly (number | null)[])[] {
  const year = Number(month.slice(0, 4));
  const monthIndex = Number(month.slice(5, 7)) - 1;
  const leading = new Date(Date.UTC(year, monthIndex, 1)).getUTCDay();
  const dayCount = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  const cells: (number | null)[] = [
    ...Array.from({ length: leading }, () => null),
    ...Array.from({ length: dayCount }, (_, index) => index + 1),
  ];
  const trailing = (DAYS_IN_WEEK - (cells.length % DAYS_IN_WEEK)) % DAYS_IN_WEEK;
  const padded = [...cells, ...Array.from({ length: trailing }, () => null)];
  return Array.from({ length: padded.length / DAYS_IN_WEEK }, (_, week) =>
    padded.slice(week * DAYS_IN_WEEK, (week + 1) * DAYS_IN_WEEK),
  );
}

export interface CalendarCell {
  day: number;
  date: string;
  /** 그날 쓴 금액. 쓰지 않은 날은 null */
  total: number | null;
  isToday: boolean;
  /** 아직 오지 않은 날: 눌리지 않는다. */
  isFuture: boolean;
}

/** 화면에 그릴 달력: 주별로, 빈칸은 null */
export function calendarCells(
  month: string,
  days: readonly Pick<WelfareCalendarDayDto, 'date' | 'total'>[],
  today: string,
): readonly (readonly (CalendarCell | null)[])[] {
  const totals = new Map(days.map((entry) => [entry.date, entry.total]));
  return monthWeeks(month).map((week) =>
    week.map((day) => {
      if (day === null) return null;
      const date = `${month}-${pad(day)}`;
      return { day, date, total: totals.get(date) ?? null, isToday: date === today, isFuture: date > today };
    }),
  );
}

/** 처음 고를 날: 이번 달이면 오늘, 지난 달이면 마지막으로 쓴 날(없으면 고르지 않는다). */
export function initialSelection(
  month: string,
  days: readonly Pick<WelfareCalendarDayDto, 'date'>[],
  today: string,
): string | null {
  if (today.startsWith(month)) return today;
  return days.at(-1)?.date ?? null;
}
