import { holidaysDtoSchema } from '@deeri/shared';
import type { ApiClient } from './client';

/** 쉬는 날(공휴일) 엔드포인트. @deeri/shared holidays.ts 맨 위의 문서 주석을 따른다. */
export function createHolidayEndpoints(client: ApiClient) {
  return {
    holidaysYear: (year: number) =>
      client.request({ method: 'GET', path: '/holidays', query: { year: String(year) }, schema: holidaysDtoSchema, auth: true }),
  };
}
