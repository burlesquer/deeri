import { z } from 'zod';

/**
 * 쉬는 날(공휴일) 계약. 달력 화면(팀 일정, 메일플러그 휴가 현황)이 주말과 함께 표시한다.
 *
 * 앱은 공공데이터포털을 직접 부르지 않는다. 서버가 하루 한 번 받아 두고 앱은 서버에서만 읽는다.
 * - 서버에 API 키가 없거나 받아 오지 못했어도, 날짜가 고정된 공휴일(신정·삼일절·어린이날·현충일·광복절·개천절·한글날·성탄절)은 항상 내려간다.
 * - 음력 명절(설날·부처님오신날·추석)과 대체·임시공휴일은 받아 온 자료에만 있다.
 * - 토요일·일요일은 들어 있지 않다(화면이 요일로 판단한다). 공휴일이 주말과 겹치면 그 날은 들어 있다.
 *
 * 엔드포인트 (Bearer. 팀이 없어도 된다)
 * GET /holidays?year=YYYY -> HolidaysDto  (year가 범위를 벗어나면 VALIDATION)
 */

export const HOLIDAY_LIMITS = {
  yearMin: 2000,
  yearMax: 2100,
  nameMax: 60,
} as const;

export const holidayYearSchema = z.coerce
  .number({ message: '연도를 다시 확인해 주세요.' })
  .int('연도를 다시 확인해 주세요.')
  .min(HOLIDAY_LIMITS.yearMin, '연도를 다시 확인해 주세요.')
  .max(HOLIDAY_LIMITS.yearMax, '연도를 다시 확인해 주세요.');

export const holidaysQuerySchema = z.object({ year: holidayYearSchema });
export type HolidaysQuery = z.infer<typeof holidaysQuerySchema>;

export const holidayDtoSchema = z.object({
  /** YYYY-MM-DD (한국 날짜) */
  date: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/),
  /** 예: '성탄절'. 같은 날에 둘이 겹치면 '어린이날, 부처님오신날' */
  name: z.string().min(1).max(HOLIDAY_LIMITS.nameMax),
});
export type HolidayDto = z.infer<typeof holidayDtoSchema>;

export const holidaysDtoSchema = z.object({
  year: z.number().int().min(HOLIDAY_LIMITS.yearMin).max(HOLIDAY_LIMITS.yearMax),
  /** 날짜순 */
  days: z.array(holidayDtoSchema),
});
export type HolidaysDto = z.infer<typeof holidaysDtoSchema>;
