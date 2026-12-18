import { useState } from 'react';
import { PeriodNav } from '../collections/PeriodNav';
import { useNow } from '../welfare/useNow';
import { mondayOf, shiftWeek, weekAgoLabel, weekLabel, weeksBetween } from './week';

/** 주가 바뀌었는지 시계를 다시 읽는 간격 */
const WEEK_TICK_MS = 60_000;
/** 얼마나 지난 주까지 넘겨 볼 수 있는지 */
const WEEKS_BACK_MAX = 52;

export interface ReportWeek {
  /** 보고 있는 주의 월요일 */
  weekStart: string;
  thisWeek: string;
  /** 서버에 보낼 주. 이번 주면 보내지 않는다(undefined): 어느 주가 이번 주인지는 서버가 정한다. */
  query: string | undefined;
  move: (weeks: -1 | 1) => void;
  /** 그 주로 바로 간다 */
  go: (weekStart: string) => void;
}

/** 보고 있는 주. 이번 주에서 몇 주 전인지로 기억하므로, 열어 둔 채 주가 바뀌면 새 이번 주를 보인다. */
export function useReportWeek(): ReportWeek {
  const [weeksAgo, setWeeksAgo] = useState(0);
  const thisWeek = mondayOf(useNow(WEEK_TICK_MS));
  const weekStart = shiftWeek(thisWeek, -weeksAgo);
  const clamp = (weeks: number): number => Math.min(Math.max(weeks, 0), WEEKS_BACK_MAX);
  return {
    weekStart,
    thisWeek,
    query: weeksAgo === 0 ? undefined : weekStart,
    move: (weeks) => setWeeksAgo((current) => clamp(current - weeks)),
    go: (target) => setWeeksAgo(clamp(weeksBetween(target, thisWeek))),
  };
}

export interface WeekNavProps {
  week: ReportWeek;
  /** 「취합 목록」을 눌렀다. 취합 화면에만 있다 */
  onHistory?: () => void;
}

/** 12월 14일(월) ~ 18일(금) ◀ 이번 주 ▶ 한 줄. 이번 주보다 뒤로는 넘길 수 없다. */
export function WeekNav({ week, onHistory }: WeekNavProps) {
  const { weekStart, thisWeek, move } = week;
  return (
    <PeriodNav
      title={weekLabel(weekStart)}
      position={weekAgoLabel(weekStart, thisWeek)}
      prev={{ label: '이전 주', onMove: weekStart > shiftWeek(thisWeek, -WEEKS_BACK_MAX) ? () => move(-1) : null }}
      next={{ label: '다음 주', onMove: weekStart < thisWeek ? () => move(1) : null }}
      onHistory={onHistory}
    />
  );
}
