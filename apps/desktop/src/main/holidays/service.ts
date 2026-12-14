import type { HolidayDto, HolidaysDto } from '@deeri/shared';
import { ok, type Result } from '../../common/result';
import type { HolidayStore } from './store';

const HOUR_MS = 60 * 60 * 1000;
/** 받아 둔 목록은 하루 동안 그대로 쓴다. */
export const HOLIDAY_REFRESH_MS = 24 * HOUR_MS;
/** 다시 받기에 실패했으면 이만큼 지난 뒤에야 다시 시도한다(달력을 넘길 때마다 서버를 두드리지 않게). */
export const HOLIDAY_RETRY_MS = HOUR_MS;

export interface HolidayServiceDeps {
  store: HolidayStore;
  /** 서버에서 그 해의 목록을 받는다(로그인 확인 포함). */
  fetchYear(year: number): Promise<Result<HolidaysDto>>;
  clock(): number;
  /** 받아 둔 목록이 바뀌었다: 두 창에 알린다. */
  onChanged(year: number): void;
  log(scope: string, error: unknown): void;
}

export interface HolidayService {
  /**
   * 그 해의 공휴일. 받아 둔 것이 있으면 기다리지 않고 바로 돌려주고, 하루가 지났으면 뒤에서 다시 받는다
   * (바뀌었으면 onChanged). 받아 둔 것이 없을 때만 서버 응답을 기다린다.
   */
  year(year: number): Promise<Result<HolidaysDto>>;
}

const sameDays = (a: readonly HolidayDto[], b: readonly HolidayDto[]): boolean =>
  a.length === b.length && a.every((day, index) => day.date === b[index]?.date && day.name === b[index]?.name);

export function createHolidayService(deps: HolidayServiceDeps): HolidayService {
  const { store, fetchYear, clock, onChanged, log } = deps;
  /** 해마다 진행 중인 요청 하나. 두 창이 같은 해를 동시에 물어도 한 번만 받는다. */
  const inflight = new Map<number, Promise<Result<HolidaysDto>>>();
  /** 해마다 마지막으로 서버에 물어본 시각(성공·실패 모두). 앱을 켠 동안만 기억한다. */
  const attemptedAt = new Map<number, number>();

  const fetchAndStore = async (year: number): Promise<Result<HolidaysDto>> => {
    attemptedAt.set(year, clock());
    const result = await fetchYear(year);
    if (!result.ok) return result;
    const before = store.load(year);
    store.save(year, result.data.days, clock());
    if (!before || !sameDays(before.days, result.data.days)) onChanged(year);
    return ok({ year, days: result.data.days });
  };

  const refresh = (year: number): Promise<Result<HolidaysDto>> => {
    const running = inflight.get(year);
    if (running) return running;
    const started = fetchAndStore(year).finally(() => inflight.delete(year));
    inflight.set(year, started);
    return started;
  };

  const due = (year: number, fetchedAt: number): boolean => {
    const now = clock();
    const lastAttempt = attemptedAt.get(year);
    return now - fetchedAt >= HOLIDAY_REFRESH_MS && (lastAttempt === undefined || now - lastAttempt >= HOLIDAY_RETRY_MS);
  };

  return {
    async year(year) {
      const cached = store.load(year);
      if (!cached) return refresh(year);
      if (due(year, cached.fetchedAt)) {
        // 뒤에서 받는다. 실패하면 받아 둔 것을 계속 쓰고, 기록만 남긴다.
        void refresh(year)
          .then((result) => {
            if (!result.ok) log('holidays', new Error(`refresh failed: ${result.error.code}`));
          })
          .catch((error: unknown) => log('holidays', error));
      }
      return ok({ year, days: cached.days });
    },
  };
}
