import { HOLIDAY_LIMITS, type HolidaysDto } from '@deeri/shared';
import { z } from 'zod';
import type { Result } from './result';

/** 렌더러가 보내는 요청: 어느 해의 공휴일인지 */
export const holidayYearInputSchema = z.object({
  year: z.number().int().min(HOLIDAY_LIMITS.yearMin).max(HOLIDAY_LIMITS.yearMax),
});
export type HolidayYearInput = z.infer<typeof holidayYearInputSchema>;

/**
 * `window.deeri.holidays`: 쉬는 날(공휴일). 엔드포인트는 @deeri/shared holidays.ts를 따른다.
 * 메인 프로세스가 해마다 받아 둔 것을 바로 돌려주고, 하루가 지났으면 뒤에서 다시 받는다.
 */
export interface HolidaysApi {
  /** 그 해의 공휴일. 받아 둔 것이 없고 서버에도 닿지 못하면 실패한다(달력은 주말만 표시한다). */
  year(input: HolidayYearInput): Promise<Result<HolidaysDto>>;
  /** 그 해의 목록이 바뀌었다(메인 → 두 창). 다시 받으면 새 목록이 온다. */
  onChanged(listener: (year: number) => void): () => void;
}
