import { useEffect, useMemo, useState } from 'react';
import { holidayMapOf, NO_HOLIDAYS, type HolidayMap } from '../../../common/rest-days';

type DaysByYear = ReadonlyMap<number, HolidayMap>;

/**
 * 그 해들의 공휴일(날짜 -> 이름). 메인 프로세스가 받아 둔 것을 바로 주므로 달력이 기다리지 않는다.
 * 받지 못한 해는 빈 채로 둔다: 달력은 주말만 표시하고, 오류를 화면에 띄우지 않는다(달력의 본래 내용이 아니다).
 * 뒤에서 다시 받은 목록이 바뀌면(holidays:changed) 그 해를 새로 받는다.
 */
export function useHolidays(years: readonly number[]): HolidayMap {
  const [byYear, setByYear] = useState<DaysByYear>(new Map());
  // 배열은 그릴 때마다 새로 만들어지므로 내용으로 비교한다.
  const key = [...new Set(years)].sort((a, b) => a - b).join(',');

  useEffect(() => {
    const wanted = key === '' ? [] : key.split(',').map(Number);
    let stale = false;
    const load = async (year: number): Promise<void> => {
      const result = await window.deeri.holidays.year({ year });
      if (stale || !result.ok) return;
      setByYear((current) => new Map([...current, [year, holidayMapOf(result.data.days)]]));
    };
    for (const year of wanted) void load(year);
    const unsubscribe = window.deeri.holidays.onChanged((year) => {
      if (wanted.includes(year)) void load(year);
    });
    return () => {
      stale = true;
      unsubscribe();
    };
  }, [key]);

  return useMemo(() => {
    const wanted = key === '' ? [] : key.split(',').map(Number);
    const maps = wanted.map((year) => byYear.get(year) ?? NO_HOLIDAYS);
    return maps.length === 1 ? (maps[0] ?? NO_HOLIDAYS) : new Map(maps.flatMap((map) => [...map]));
  }, [byYear, key]);
}
