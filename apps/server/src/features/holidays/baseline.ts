import type { HolidayDto } from '@deeri/shared';

/**
 * 날짜가 해마다 같은 공휴일. 네트워크 없이도 항상 내려 줄 수 있는 바탕이다.
 * 음력 명절(설날·부처님오신날·추석)과 대체·임시공휴일은 계산할 수 없어 여기에 없다. 짐작한 날짜를 적어 넣지 않는다.
 */
const FIXED_HOLIDAYS: readonly { monthDay: string; name: string }[] = [
  { monthDay: '01-01', name: '신정' },
  { monthDay: '03-01', name: '삼일절' },
  { monthDay: '05-05', name: '어린이날' },
  { monthDay: '06-06', name: '현충일' },
  { monthDay: '08-15', name: '광복절' },
  { monthDay: '10-03', name: '개천절' },
  { monthDay: '10-09', name: '한글날' },
  { monthDay: '12-25', name: '성탄절' },
];

export function fixedHolidaysOf(year: number): HolidayDto[] {
  return FIXED_HOLIDAYS.map(({ monthDay, name }) => ({ date: `${year}-${monthDay}`, name }));
}

/**
 * 바탕 위에 받아 온 자료를 얹는다. 같은 날이면 받아 온 이름을 쓴다(예: '1월1일' 대신 API가 주는 이름).
 * 그래서 받아 온 자료가 모자라도 바탕보다 적어지지는 않는다. 날짜순으로 돌려준다.
 */
export function mergeHolidays(baseline: readonly HolidayDto[], fetched: readonly HolidayDto[]): HolidayDto[] {
  const byDate = new Map<string, string>([...baseline, ...fetched].map((day) => [day.date, day.name]));
  return [...byDate.entries()]
    .map(([date, name]) => ({ date, name }))
    .sort((a, b) => a.date.localeCompare(b.date));
}
