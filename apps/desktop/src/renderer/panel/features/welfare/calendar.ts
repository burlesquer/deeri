import type { WelfareCalendarDayDto } from '@deeri/shared';
import type { DayMark } from '../../../shared/calendar/MonthCalendar';
import { compactAmount, formatWon } from './money';

/** 복후비 캘린더의 내용. (순수 계산) 달력의 틀은 shared/calendar가 그린다. */

/** 쓴 날의 칸: 그날 쓴 금액과 채운 모서리. 쓰지 않은 날은 null */
export function spendMark(total: number | null): DayMark | null {
  if (total === null) return null;
  return { text: compactAmount(total), label: `${formatWon(total)} 사용`, corner: 'filled' };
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
