import { restDayOf, restLabel, type HolidayMap, type RestDay } from '../../../common/rest-days';

/**
 * 한 달 달력의 날짜 계산. (순수 계산)
 * 날짜는 한국 시간 기준 문자열이다: 날짜 'YYYY-MM-DD', 달 'YYYY-MM'. 한 주는 일요일부터 토요일까지다.
 * 여러 화면이 함께 쓰므로 여기에는 날짜에 관한 것만 둔다. 금액, 휴가, 일정 같은 내용은 각 화면이 계산한다.
 */
export const WEEKDAY_LABELS = ['일', '월', '화', '수', '목', '금', '토'] as const;
const DAYS_IN_WEEK = 7;

/**
 * 달력 한 칸의 높이(아래 선 포함, px). 바꾸면 세 화면의 창 높이가 모두 바뀐다:
 * 여섯 주인 달도 창(최대 800px)에 들어가는지 확인한다.
 */
export const CAL_DAY_HEIGHT_PX = 54;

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

export interface MonthCell {
  day: number;
  date: string;
  isToday: boolean;
  /** 아직 오지 않은 날 */
  isFuture: boolean;
  /** 쉬는 날(주말·공휴일)인지와 공휴일 이름 */
  rest: RestDay;
}

/** 화면에 그릴 달력: 주별로, 빈칸은 null. 공휴일 자료가 없어도 주말은 쉬는 날로 표시된다. */
export function monthCells(
  month: string,
  today: string,
  holidays: HolidayMap,
): readonly (readonly (MonthCell | null)[])[] {
  return monthWeeks(month).map((week) =>
    week.map((day) => {
      if (day === null) return null;
      const date = `${month}-${pad(day)}`;
      return { day, date, isToday: date === today, isFuture: date > today, rest: restDayOf(date, holidays) };
    }),
  );
}

/** 달력 칸을 읽어 주는 말: '25일 오늘, 쉬는 날(성탄절), 2명 휴가'. 뒤쪽(detail)은 화면이 정한다. */
export function cellLabel(cell: MonthCell, detail: string | null): string {
  return `${cell.day}일${cell.isToday ? ' 오늘' : ''}${restLabel(cell.rest)}${detail ? `, ${detail}` : ''}`;
}

/** 고른 날의 제목: '12월 10일 (목) · 3건'. 공휴일이면 날짜 뒤에 이름: '12월 25일 (금) · 성탄절 · 1건' */
export function dayHeading(date: string, holiday: string | null, detail: string): string {
  const weekday = WEEKDAY_LABELS[new Date(`${date}T00:00:00Z`).getUTCDay()];
  const day = `${Number(date.slice(5, 7))}월 ${Number(date.slice(8, 10))}일 (${weekday})`;
  return [day, holiday, detail].filter(Boolean).join(' · ');
}
