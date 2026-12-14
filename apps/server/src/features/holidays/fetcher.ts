import { HOLIDAY_LIMITS, type HolidayDto } from '@deeri/shared';
import { z } from 'zod';
import { SECOND_MS } from '../../lib/clock.js';

/**
 * 공공데이터포털 "한국천문연구원_특일 정보"의 공휴일 조회(getRestDeInfo).
 * 응답 모양이 조금이라도 다르면 받아 오지 못한 것으로 본다(잘못 읽은 날짜를 저장하느니 전에 받아 둔 것을 쓴다).
 * 오류 문구에는 주소와 키를 넣지 않는다: 주소에 serviceKey가 들어 있다.
 */
const ENDPOINT = 'https://apis.data.go.kr/B090041/openapi/service/SpcdeInfoService/getRestDeInfo';
const ROWS = 100;
const TIMEOUT_MS = 10 * SECOND_MS;
const RESULT_OK = '00';
const NAME_SEPARATOR = ', ';

/**
 * 포털이 쓰는 공식 이름 가운데 낯선 것을 익숙한 이름으로 바꾼다. 「대체공휴일(기독탄신일)」처럼 안에 든 것도 바뀐다.
 * 앞의 것은 이름 전체가 같을 때만 바꾼다(날짜처럼 생겨 다른 이름 안에 들어 있을 수 없다).
 */
const FAMILIAR_WHOLE_NAMES: Readonly<Record<string, string>> = { '1월1일': '신정' };
const FAMILIAR_NAME_PARTS: readonly (readonly [string, string])[] = [['기독탄신일', '성탄절']];

export function familiarName(official: string): string {
  const whole = FAMILIAR_WHOLE_NAMES[official];
  if (whole) return whole;
  return FAMILIAR_NAME_PARTS.reduce((name, [from, to]) => name.replaceAll(from, to), official);
}

export type FetchLike = (input: string, init: { signal: AbortSignal }) => Promise<Pick<Response, 'ok' | 'status' | 'json'>>;

/** 그 해의 공휴일을 받아 온다. 실패하면 HolidayFetchError */
export type HolidayFetcher = (year: number) => Promise<HolidayDto[]>;

export class HolidayFetchError extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = 'HolidayFetchError';
  }
}

const itemSchema = z.object({
  // 20261225 같은 숫자. 문자열로 올 때도 받는다.
  locdate: z.union([z.number().int(), z.string().regex(/^\d{8}$/)]),
  dateName: z.string().trim().min(1),
  isHoliday: z.enum(['Y', 'N']),
});
type Item = z.infer<typeof itemSchema>;

const responseSchema = z.object({
  response: z.object({
    header: z.object({ resultCode: z.union([z.string(), z.number()]) }),
    body: z.object({
      // 한 건도 없으면 items가 ""이고, 한 건이면 item이 배열이 아니라 객체 하나다.
      items: z.union([
        z.literal(''),
        z.object({ item: z.union([itemSchema, z.array(itemSchema)]) }),
      ]),
    }),
  }),
});

function itemsOf(items: z.infer<typeof responseSchema>['response']['body']['items']): Item[] {
  if (items === '') return [];
  return Array.isArray(items.item) ? items.item : [items.item];
}

/** 20261225 -> '2026-12-25'. 실제로 없는 날이거나 다른 해면 null */
function dateOf(locdate: number | string, year: number): string | null {
  const digits = String(locdate);
  if (!/^\d{8}$/.test(digits)) return null;
  const date = `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`;
  const parsed = new Date(`${date}T00:00:00Z`);
  const real = !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
  return real && date.startsWith(`${year}-`) ? date : null;
}

/** 같은 날에 둘이 겹치면(어린이날과 부처님오신날) 이름을 이어 한 줄로 만든다. */
function toDays(items: readonly Item[], year: number): HolidayDto[] {
  const names = new Map<string, string[]>();
  for (const item of items) {
    if (item.isHoliday !== 'Y') continue;
    const date = dateOf(item.locdate, year);
    if (!date) throw new HolidayFetchError('unexpected date in response');
    const known = names.get(date) ?? [];
    const name = familiarName(item.dateName);
    names.set(date, known.includes(name) ? known : [...known, name]);
  }
  return [...names.entries()]
    .map(([date, list]) => ({ date, name: list.join(NAME_SEPARATOR).slice(0, HOLIDAY_LIMITS.nameMax) }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

/** 포털은 키를 인코딩한 것과 안 한 것 두 가지로 준다. 인코딩된 것을 넣었으면 한 번 풀어서 두 번 인코딩되지 않게 한다. */
function plainKey(apiKey: string): string {
  if (!apiKey.includes('%')) return apiKey;
  try {
    return decodeURIComponent(apiKey);
  } catch {
    return apiKey;
  }
}

export interface HolidayFetcherOptions {
  apiKey: string;
  fetch?: FetchLike;
  timeoutMs?: number;
}

export function createHolidayFetcher(options: HolidayFetcherOptions): HolidayFetcher {
  const doFetch: FetchLike = options.fetch ?? ((input, init) => fetch(input, init));
  const timeoutMs = options.timeoutMs ?? TIMEOUT_MS;
  const key = plainKey(options.apiKey);

  return async (year) => {
    const query = new URLSearchParams({
      serviceKey: key,
      solYear: String(year),
      numOfRows: String(ROWS),
      _type: 'json',
    });
    let payload: unknown;
    try {
      const response = await doFetch(`${ENDPOINT}?${query.toString()}`, { signal: AbortSignal.timeout(timeoutMs) });
      if (!response.ok) throw new HolidayFetchError(`http ${response.status}`);
      // 키가 틀리면 200에 XML 오류가 온다. JSON으로 읽히지 않으면 실패다.
      payload = await response.json();
    } catch (error) {
      if (error instanceof HolidayFetchError) throw error;
      // 원래 오류에는 주소(키 포함)가 들어 있을 수 있어 이름만 남긴다.
      throw new HolidayFetchError(error instanceof Error ? `request failed (${error.name})` : 'request failed');
    }
    const parsed = responseSchema.safeParse(payload);
    if (!parsed.success) throw new HolidayFetchError('unexpected response shape');
    const { header, body } = parsed.data.response;
    if (String(header.resultCode) !== RESULT_OK) throw new HolidayFetchError(`result code ${String(header.resultCode).slice(0, 8)}`);
    return toDays(itemsOf(body.items), year);
  };
}
