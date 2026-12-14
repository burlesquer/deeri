import type { HolidayDto } from '@deeri/shared';
import { inTransaction, type Db } from '../../db/connection.js';
import { text } from '../../db/row.js';

/** 받아 온 자료의 출처. 지금은 공공데이터포털(특일 정보) 하나뿐이다. */
export const HOLIDAY_SOURCE_API = 'api';

export interface HolidayRepository {
  /** 그 해에 저장된 날 (날짜순) */
  listByYear(year: number): HolidayDto[];
  /** 그 해의 받아 온 자료를 통째로 바꾼다. 취소된 임시공휴일이 남지 않는다. */
  replaceYear(year: number, days: readonly HolidayDto[], at: number): void;
}

export function createHolidayRepository(db: Db): HolidayRepository {
  const yearPattern = (year: number): string => `${year}-%`;
  return {
    listByYear: (year) =>
      db
        .prepare('SELECT date, name FROM holidays WHERE date LIKE ? ORDER BY date')
        .all(yearPattern(year))
        .map((row) => ({ date: text(row, 'date'), name: text(row, 'name') })),

    replaceYear: (year, days, at) => {
      inTransaction(db, () => {
        db.prepare('DELETE FROM holidays WHERE date LIKE ? AND source = ?').run(yearPattern(year), HOLIDAY_SOURCE_API);
        const insert = db.prepare(
          `INSERT INTO holidays (date, name, source, updated_at) VALUES (?, ?, ?, ?)
           ON CONFLICT (date) DO UPDATE SET name = excluded.name, source = excluded.source, updated_at = excluded.updated_at`,
        );
        for (const day of days) insert.run(day.date, day.name, HOLIDAY_SOURCE_API, at);
      });
    },
  };
}
