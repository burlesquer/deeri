import type { HolidayDto, HolidaysDto } from '@deeri/shared';
import type { Clock } from '../../lib/clock.js';
import { fixedHolidaysOf, mergeHolidays } from './baseline.js';
import type { HolidayFetcher } from './fetcher.js';
import type { HolidayRepository } from './repository.js';

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

export interface HolidayLogger {
  info(fields: object, message: string): void;
  warn(fields: object, message: string): void;
}

export interface HolidayService {
  /** 그 해의 쉬는 날: 날짜가 고정된 공휴일 + 받아 둔 자료 (날짜순) */
  year(year: number): HolidaysDto;
  /** 그 날('YYYY-MM-DD')이 공휴일인지. 주말은 치지 않는다. */
  isHoliday(date: string): boolean;
  /**
   * 올해와 내년(한국 시간)을 다시 받아 온다. 받아 오는 방법(API 키)이 없으면 아무것도 하지 않는다.
   * 실패해도 던지지 않는다: 기록만 남기고 저장된 것을 그대로 둔다.
   */
  refresh(): Promise<void>;
}

interface Deps {
  holidays: HolidayRepository;
  /** API 키가 없으면 null: 밖으로 나가지 않고 바탕만 내려 준다. */
  fetcher: HolidayFetcher | null;
  clock: Clock;
  log: HolidayLogger;
}

export function createHolidayService(deps: Deps): HolidayService {
  const { holidays, fetcher, clock, log } = deps;

  const refreshYear = async (fetchYear: HolidayFetcher, year: number): Promise<void> => {
    try {
      const days = await fetchYear(year);
      // 공휴일이 하나도 없는 해는 없다. 빈 응답은 아직 자료가 없거나(먼 해) 포털 쪽 문제로 보고, 받아 둔 것을 지우지 않는다.
      if (days.length === 0) {
        log.info({ year }, 'holiday refresh returned no days; keeping stored data');
        return;
      }
      holidays.replaceYear(year, days, clock());
      log.info({ year, count: days.length }, 'holidays refreshed');
    } catch (error) {
      // fetcher의 오류 문구에는 주소와 키가 없다. 그 밖의 오류는 이름만 남긴다.
      const reason = error instanceof Error ? (error.name === 'HolidayFetchError' ? error.message : error.name) : 'unknown';
      log.warn({ year, reason }, 'holiday refresh failed; keeping stored data');
    }
  };

  const daysOf = (year: number): HolidayDto[] => mergeHolidays(fixedHolidaysOf(year), holidays.listByYear(year));

  return {
    year: (year) => ({ year, days: daysOf(year) }),
    isHoliday: (date) => daysOf(Number(date.slice(0, 4))).some((day) => day.date === date),

    async refresh() {
      if (!fetcher) return;
      const thisYear = new Date(clock() + KST_OFFSET_MS).getUTCFullYear();
      for (const year of [thisYear, thisYear + 1]) await refreshYear(fetcher, year);
    },
  };
}
