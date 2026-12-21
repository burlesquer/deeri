import { z } from 'zod';
import { asanaRepeatSchema, type AsanaBooking, type AsanaRepeat, type AsanaRepeatClash } from '../../common/asana';
import { repeatDaysAfter } from '../../common/asana-repeat';
import { overlaps } from '../../common/asana-time';

/**
 * 아사나의 「반복으로 설정」(작업의 recurrence)을 읽고 쓴다. (순수 변환)
 * 문서에 없는 필드라, 아사나 화면이 저장하는 모양을 그대로 따른다:
 * - 매주        { type: 'weekly', data: { days_of_week: [1, 3], frequency: 1 } }   요일은 일요일이 0
 * - 매월(요일)  { type: 'monthly', data: { days_of_week: [1], nth_weekday: 3, frequency: 1 } }   nth_weekday 5는 마지막
 * - 매월(날짜)  { type: 'monthly', data: { date: 21, frequency: 1 } }
 * - 매년        { type: 'yearly', data: { date: 21, month: 11 } }   month는 1월이 0
 * - 정기적으로  { type: 'periodically', data: { days_after_completion: 3 } }
 * - 매일        { type: 'daily' },  반복 없음 { type: 'never' }
 */
const dataSchema = z
  .object({
    days_of_week: z.array(z.number()).nullish(),
    frequency: z.number().nullish(),
    nth_weekday: z.number().nullish(),
    date: z.number().nullish(),
    days_after_completion: z.number().nullish(),
  })
  .nullish();
const recurrenceSchema = z.object({ type: z.string(), data: dataSchema });

type RecurrenceData = NonNullable<z.infer<typeof dataSchema>>;

function readRepeat(type: string, data: RecurrenceData): unknown {
  const every = data.frequency ?? 1;
  switch (type) {
    case 'daily':
      return { type: 'daily' };
    case 'weekly':
      return { type: 'weekly', weekdays: data.days_of_week ?? [], every };
    case 'monthly':
      return data.days_of_week?.length && data.nth_weekday
        ? { type: 'monthlyWeekday', weekday: data.days_of_week[0], nth: data.nth_weekday, every }
        : { type: 'monthlyDate', date: data.date, every };
    case 'yearly':
      return { type: 'yearly' };
    case 'periodically':
      return { type: 'periodic', days: data.days_after_completion };
    default:
      return null;
  }
}

/** 아사나의 recurrence를 반복 규칙으로. 반복하지 않거나 읽을 수 없는 모양이면 null */
export function toRepeat(raw: unknown): AsanaRepeat | null {
  const recurrence = recurrenceSchema.safeParse(raw);
  if (!recurrence.success) return null;
  const repeat = asanaRepeatSchema.safeParse(readRepeat(recurrence.data.type, recurrence.data.data ?? {}));
  return repeat.success ? repeat.data : null;
}

const MONTH_START = 5;
const DATE_START = 8;

/** 반복 규칙을 아사나에 보낼 recurrence로. day는 그 회의의 날짜(매년의 달과 날짜가 된다). */
export function toRecurrence(repeat: AsanaRepeat | null, day: string): Record<string, unknown> {
  if (!repeat) return { type: 'never' };
  switch (repeat.type) {
    case 'daily':
      return { type: 'daily' };
    case 'weekly':
      return { type: 'weekly', data: { days_of_week: [...repeat.weekdays].sort((a, b) => a - b), frequency: repeat.every } };
    case 'monthlyWeekday':
      return { type: 'monthly', data: { days_of_week: [repeat.weekday], nth_weekday: repeat.nth, frequency: repeat.every } };
    case 'monthlyDate':
      return { type: 'monthly', data: { date: repeat.date, frequency: repeat.every } };
    case 'yearly':
      return {
        type: 'yearly',
        data: { date: Number(day.slice(DATE_START, DATE_START + 2)), month: Number(day.slice(MONTH_START, MONTH_START + 2)) - 1 },
      };
    case 'periodic':
      return { type: 'periodically', data: { days_after_completion: repeat.days } };
  }
}

/**
 * 반복 회의의 앞날 회차를 「반복 예정」 예약으로 펴서 덧붙인다(from부터 until까지).
 * 끝났는데 완료되지 않은 채 남은 반복 작업이 지난 날을 차지하지 않게, from(오늘) 앞의 회차는 버린다.
 * 아사나에는 지금 회차의 작업 하나만 있으므로, 그 뒤의 자리는 규칙으로 셈해서 채운다.
 */
export function withPlanned(bookings: readonly AsanaBooking[], from: string, until: string): AsanaBooking[] {
  const planned = bookings.flatMap((booking) =>
    booking.repeat
      ? repeatDaysAfter(booking.day, booking.repeat, until)
          .filter((day) => day >= from)
          .map((day): AsanaBooking => ({ ...booking, day, planned: true }))
      : [],
  );
  return [...bookings, ...planned];
}

export interface ClashQuery {
  roomGid: string;
  startMin: number;
  endMin: number;
  /** 확인할 날들 */
  days: readonly string[];
}

/** 그 룸의 그 시간이 다른 회의와 겹치는 날들. 하루에 하나씩, 날짜 순서로 */
export function clashesOf(bookings: readonly AsanaBooking[], query: ClashQuery): AsanaRepeatClash[] {
  const inRoom = bookings.filter(
    (booking) => booking.roomGid === query.roomGid && overlaps(booking.startMin, booking.endMin, query.startMin, query.endMin),
  );
  return [...new Set(query.days)].sort().flatMap((day) => {
    // 진짜 작업이 있으면 그쪽을, 없으면 반복 예정을 알려 준다.
    const sameDay = inRoom.filter((booking) => booking.day === day);
    const clash = sameDay.find((booking) => !booking.planned) ?? sameDay[0];
    return clash ? [{ day, title: clash.title, ownerName: clash.ownerName }] : [];
  });
}
