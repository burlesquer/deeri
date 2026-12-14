import { HOLIDAY_LIMITS, holidayDtoSchema, type HolidayDto } from '@deeri/shared';
import { z } from 'zod';
import { logError } from '../log';

/** 받아 둘 해의 수. 넘으면 가장 오래전에 받은 해부터 버린다(파일이 끝없이 커지지 않게). */
const YEARS_KEPT = 12;
const TEMP_SUFFIX = '.tmp';
const SCOPE = 'holidays-store';

const yearEntrySchema = z.object({
  /** 서버에서 받은 시각(epoch ms) */
  fetchedAt: z.number().int().nonnegative(),
  days: z.array(holidayDtoSchema),
});
export type StoredHolidayYear = z.infer<typeof yearEntrySchema>;
const fileSchema = z.record(z.string(), z.unknown());

export interface HolidayFileSystem {
  existsSync(path: string): boolean;
  readFileSync(path: string, encoding: 'utf8'): string;
  writeFileSync(path: string, data: string, encoding: 'utf8'): void;
  renameSync(from: string, to: string): void;
}

export interface HolidayStore {
  /** 받아 둔 적이 없거나 읽을 수 없으면 null */
  load(year: number): StoredHolidayYear | null;
  /** 저장했으면 true */
  save(year: number, days: readonly HolidayDto[], fetchedAt: number): boolean;
}

const isYear = (year: number): boolean =>
  Number.isInteger(year) && year >= HOLIDAY_LIMITS.yearMin && year <= HOLIDAY_LIMITS.yearMax;

/**
 * 해마다 받은 공휴일을 userData 아래 JSON 파일 하나에 둔다. 달력이 바로 뜨고, 서버에 닿지 못해도 보인다.
 * 누구나 아는 자료라 암호화하지 않고, 계정과도 무관하다.
 */
export function createHolidayStore(fs: HolidayFileSystem, filePath: string): HolidayStore {
  /** 한 해의 값이 깨져 있어도 그 해만 버린다. */
  const read = (): ReadonlyMap<number, StoredHolidayYear> => {
    if (!fs.existsSync(filePath)) return new Map();
    try {
      const file = fileSchema.safeParse(JSON.parse(fs.readFileSync(filePath, 'utf8')));
      if (!file.success) return new Map();
      const entries = Object.entries(file.data).flatMap(([key, value]): [number, StoredHolidayYear][] => {
        const entry = yearEntrySchema.safeParse(value);
        return isYear(Number(key)) && entry.success ? [[Number(key), entry.data]] : [];
      });
      return new Map(entries);
    } catch (error) {
      logError(SCOPE, error);
      return new Map();
    }
  };

  /** 쓰다가 꺼져도 반쯤 쓰인 파일이 남지 않도록, 옆에 다 쓴 뒤에 바꿔 끼운다. */
  const write = (years: ReadonlyMap<number, StoredHolidayYear>): boolean => {
    try {
      fs.writeFileSync(filePath + TEMP_SUFFIX, JSON.stringify(Object.fromEntries(years)), 'utf8');
      fs.renameSync(filePath + TEMP_SUFFIX, filePath);
      return true;
    } catch (error) {
      logError(SCOPE, error);
      return false;
    }
  };

  return {
    load: (year) => read().get(year) ?? null,
    save(year, days, fetchedAt) {
      const entry = yearEntrySchema.safeParse({ fetchedAt, days });
      if (!isYear(year) || !entry.success) return false;
      const kept = [...new Map([...read(), [year, entry.data]])]
        .sort(([, a], [, b]) => b.fetchedAt - a.fetchedAt)
        .slice(0, YEARS_KEPT);
      return write(new Map(kept));
    },
  };
}
