import type { AutoCollectionSettings } from '@deeri/shared';
import { DAY_MS, MINUTE_MS } from '../../lib/clock.js';
import { addMonths, currentMonth, today } from '../welfare/dates.js';

/** 자동 취합 요청의 때를 셈한다. 날짜와 시각은 모두 한국 시간이다. */

type SendRule = Pick<AutoCollectionSettings, 'cycle' | 'weekday' | 'monthDay' | 'date' | 'time'>;
type DeadlineRule = Pick<AutoCollectionSettings, 'deadlineDays' | 'deadlineTime'>;

const DAYS_PER_WEEK = 7;

/** 그 날짜의 그 시각('HH:MM') */
const momentOf = (date: string, time: string): number => {
  const minutes = Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
  return Date.parse(`${date}T00:00:00+09:00`) + minutes * MINUTE_MS;
};

/** 0(일) ~ 6(토) */
const weekdayOf = (date: string): number => new Date(`${date}T00:00:00Z`).getUTCDay();

const nextWeekly = ({ weekday, time }: SendRule, after: number): number => {
  const days = Array.from({ length: DAYS_PER_WEEK + 1 }, (_, offset) => today(after + offset * DAY_MS));
  const moments = days.filter((date) => weekdayOf(date) === weekday).map((date) => momentOf(date, time));
  // 여드레 안에 그 요일이 두 번 들기도 한다: 오늘 것이 지났으면 다음 주 것
  return moments.find((moment) => moment > after) ?? momentOf(days[DAYS_PER_WEEK] ?? today(after), time);
};

const nextMonthly = ({ monthDay, time }: SendRule, after: number): number => {
  const month = currentMonth(after);
  const inMonth = (delta: number): number => momentOf(`${addMonths(month, delta)}-${String(monthDay).padStart(2, '0')}`, time);
  const thisMonth = inMonth(0);
  return thisMonth > after ? thisMonth : inMonth(1);
};

/** after보다 뒤의 가장 가까운 보내는 때. 한 번만 보내는 날이 이미 지났으면 null */
export function nextSendAt(rule: SendRule, after: number): number | null {
  if (rule.cycle === 'weekly') return nextWeekly(rule, after);
  if (rule.cycle === 'monthly') return nextMonthly(rule, after);
  const moment = rule.date === null ? Number.NaN : momentOf(rule.date, rule.time);
  return moment > after ? moment : null;
}

/** 보낸 때(sentAt)의 서명 기한 */
export function deadlineAt({ deadlineDays, deadlineTime }: DeadlineRule, sentAt: number): number {
  return momentOf(today(sentAt + deadlineDays * DAY_MS), deadlineTime);
}
