import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import type { HolidaysDto } from '@deeri/shared';
import { openDatabase, type Db } from '../src/db/connection.js';
import { migrate } from '../src/db/migrate.js';
import { fixedHolidaysOf, mergeHolidays } from '../src/features/holidays/baseline.js';
import { createHolidayFetcher, HolidayFetchError, type FetchLike } from '../src/features/holidays/fetcher.js';
import { createHolidayRepository } from '../src/features/holidays/repository.js';
import { createHolidayService, type HolidayLogger } from '../src/features/holidays/service.js';
import { call, createTestApp, dataOf, errorCodeOf, signupPersonal, type TestContext } from './helpers/testApp.js';

const API_KEY = 'secret-key/with+symbols==';
const FIXED_2026 = [
  { date: '2026-01-01', name: '신정' },
  { date: '2026-03-01', name: '삼일절' },
  { date: '2026-05-05', name: '어린이날' },
  { date: '2026-06-06', name: '현충일' },
  { date: '2026-08-15', name: '광복절' },
  { date: '2026-10-03', name: '개천절' },
  { date: '2026-10-09', name: '한글날' },
  { date: '2026-12-25', name: '성탄절' },
];

/** 공공데이터포털이 2026년에 실제로 돌려준 응답(키 없음). 모양이 바뀌면 이 파일을 새로 받아 맞춘다. */
const REAL_2026: unknown = JSON.parse(readFileSync(new URL('./fixtures/holiday-api-2026.json', import.meta.url), 'utf8'));

const item = (locdate: number, dateName: string, isHoliday = 'Y') => ({
  dateKind: '01',
  dateName,
  isHoliday,
  locdate,
  seq: 1,
});
const envelope = (items: unknown, resultCode: unknown = '00') => ({
  response: { header: { resultCode, resultMsg: 'NORMAL SERVICE.' }, body: { items, numOfRows: 100, pageNo: 1, totalCount: 0 } },
});

interface FakeFetch {
  fetch: FetchLike;
  urls: string[];
}
/** 해마다 정해 둔 응답을 돌려준다. 함수면 불러서(던질 수도 있다) 쓴다. */
function fakeFetch(byYear: Record<number, unknown>): FakeFetch {
  const urls: string[] = [];
  return {
    urls,
    fetch: async (url) => {
      urls.push(url);
      const year = Number(new URL(url).searchParams.get('solYear'));
      const answer = byYear[year];
      const body = typeof answer === 'function' ? (answer as () => unknown)() : answer;
      return { ok: true, status: 200, json: async () => body };
    },
  };
}

describe('fixed-date holidays and merging', () => {
  test('the same eight days every year, in date order', () => {
    expect(fixedHolidaysOf(2026)).toEqual(FIXED_2026);
    expect(fixedHolidaysOf(2031).map((day) => day.date)).toEqual(FIXED_2026.map((day) => day.date.replace('2026', '2031')));
  });

  test('fetched days are added, and a fetched name wins on the same date', () => {
    const merged = mergeHolidays(fixedHolidaysOf(2026), [
      { date: '2026-01-01', name: '1월1일' },
      { date: '2026-02-17', name: '설날' },
    ]);

    expect(merged).toHaveLength(9);
    expect(merged.slice(0, 2)).toEqual([
      { date: '2026-01-01', name: '1월1일' },
      { date: '2026-02-17', name: '설날' },
    ]);
  });
});

describe('holiday fetcher (getRestDeInfo)', () => {
  const fetchYear = (answer: unknown, year = 2026) => createHolidayFetcher({ apiKey: API_KEY, fetch: fakeFetch({ [year]: answer }).fetch })(year);

  test('asks for the year as JSON with the key url-encoded once', async () => {
    const fake = fakeFetch({ 2026: envelope('') });
    await createHolidayFetcher({ apiKey: API_KEY, fetch: fake.fetch })(2026);
    await createHolidayFetcher({ apiKey: encodeURIComponent(API_KEY), fetch: fake.fetch })(2026);

    const url = new URL(fake.urls[0] ?? '');
    expect(url.origin + url.pathname).toBe('https://apis.data.go.kr/B090041/openapi/service/SpcdeInfoService/getRestDeInfo');
    expect(Object.fromEntries(url.searchParams)).toEqual({ serviceKey: API_KEY, solYear: '2026', numOfRows: '100', _type: 'json' });
    // 인코딩된 키를 넣어도 같은 주소가 된다.
    expect(fake.urls[1]).toBe(fake.urls[0]);
  });

  test('reads an array of items, keeping only isHoliday Y, in date order', async () => {
    const days = await fetchYear(
      envelope({ item: [item(20261225, '기독탄신일'), item(20260217, '설날'), item(20260405, '식목일', 'N')] }),
    );

    expect(days).toEqual([
      { date: '2026-02-17', name: '설날' },
      { date: '2026-12-25', name: '성탄절' },
    ]);
  });

  test('shows familiar names, also inside a substitute holiday name, and leaves the rest alone', async () => {
    const days = await fetchYear(
      envelope({ item: [item(20270101, '1월1일'), item(20271225, '기독탄신일'), item(20271227, '대체공휴일(기독탄신일)'), item(20270206, '설날')] }),
      2027,
    );
    expect(days.map((day) => day.name)).toEqual(['신정', '설날', '성탄절', '대체공휴일(성탄절)']);
  });

  test('reads the real 2026 response: 22 days, with the unfamiliar official names (1월1일, 기독탄신일) shown as 신정 and 성탄절', async () => {
    const days = await fetchYear(REAL_2026);

    expect(days).toHaveLength(22);
    expect(days[0]).toEqual({ date: '2026-01-01', name: '신정' });
    expect(days.at(-1)).toEqual({ date: '2026-12-25', name: '성탄절' });
    expect(days).toContainEqual({ date: '2026-03-02', name: '대체공휴일(삼일절)' });
    expect(days).toContainEqual({ date: '2026-05-01', name: '노동절' });
    expect(days.filter((day) => day.name === '추석').map((day) => day.date)).toEqual(['2026-09-24', '2026-09-25', '2026-09-26']);
    // 그 해의 고정 공휴일과 합쳐도 늘지 않는다: API가 모두 담고 있고 이름은 API 것이 이긴다.
    const merged = mergeHolidays(fixedHolidaysOf(2026), days);
    expect(merged).toEqual(days);
  });

  test('reads a single item that is an object, not an array', async () => {
    expect(await fetchYear(envelope({ item: item(20260301, '삼일절') }))).toEqual([{ date: '2026-03-01', name: '삼일절' }]);
  });

  test('reads an empty year (items is an empty string)', async () => {
    expect(await fetchYear(envelope(''))).toEqual([]);
  });

  test('two holidays on one day become one entry', async () => {
    const days = await fetchYear(
      envelope({ item: [item(20250505, '어린이날'), item(20250505, '부처님오신날'), item(20250505, '어린이날')] }),
      2025,
    );

    expect(days).toEqual([{ date: '2025-05-05', name: '어린이날, 부처님오신날' }]);
  });

  test('anything unexpected is a failed fetch', async () => {
    const bad: unknown[] = [
      null,
      '<OpenAPI_ServiceResponse>SERVICE_KEY_IS_NOT_REGISTERED_ERROR</OpenAPI_ServiceResponse>',
      {},
      envelope({ item: [item(20261225, '성탄절')] }, '30'),
      envelope({ item: [{ dateName: '성탄절', isHoliday: 'Y' }] }),
      envelope({ item: [item(20261225, '성탄절', 'yes')] }),
      envelope({ item: [item(20261340, '없는 날')] }),
      envelope({ item: [item(20271225, '다른 해')] }),
      envelope({ item: [item(20261225, '')] }),
      envelope(null),
      envelope([]),
    ];
    for (const answer of bad) {
      await expect(fetchYear(answer), JSON.stringify(answer)).rejects.toBeInstanceOf(HolidayFetchError);
    }
  });

  test('http errors, network errors and timeouts fail without leaking the key or address', async () => {
    const failing: FetchLike[] = [
      async () => ({ ok: false, status: 500, json: async () => ({}) }),
      async (url) => {
        throw new TypeError(`fetch failed for ${url}`);
      },
      async () => ({
        ok: true,
        status: 200,
        json: async () => {
          throw new SyntaxError('Unexpected token <');
        },
      }),
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init.signal.addEventListener('abort', () => reject(init.signal.reason));
        }),
    ];
    for (const fetch of failing) {
      const error: unknown = await createHolidayFetcher({ apiKey: API_KEY, fetch, timeoutMs: 20 })(2026).catch((e: unknown) => e);

      expect(error).toBeInstanceOf(HolidayFetchError);
      const message = (error as Error).message;
      expect(message).not.toContain('secret-key');
      expect(message).not.toContain('apis.data.go.kr');
    }
  });
});

describe('holiday service', () => {
  let db: Db;
  let logs: { level: 'info' | 'warn'; fields: object; message: string }[];
  const log: HolidayLogger = {
    info: (fields, message) => logs.push({ level: 'info', fields, message }),
    warn: (fields, message) => logs.push({ level: 'warn', fields, message }),
  };
  // 2026-12-14 12:00 KST
  const NOW = Date.UTC(2026, 11, 14, 3);
  const serviceWith = (fetch: FetchLike | null, now = NOW) =>
    createHolidayService({
      holidays: createHolidayRepository(db),
      fetcher: fetch ? createHolidayFetcher({ apiKey: API_KEY, fetch }) : null,
      clock: () => now,
      log,
    });
  const namesOf = (dto: HolidaysDto) => dto.days.map((day) => `${day.date} ${day.name}`);

  beforeEach(() => {
    db = openDatabase(':memory:');
    migrate(db);
    logs = [];
  });
  afterEach(() => db.close());

  test('without a key it serves the fixed days and never calls out', async () => {
    const service = serviceWith(null);

    await service.refresh();

    expect(service.year(2026)).toEqual({ year: 2026, days: FIXED_2026 });
    expect(db.prepare('SELECT COUNT(*) AS n FROM holidays').get()).toEqual({ n: 0 });
    expect(logs).toEqual([]);
  });

  test('refresh fetches this year and next year (KST) and merges them over the fixed days', async () => {
    const fake = fakeFetch({
      2026: envelope({ item: [item(20260217, '설날'), item(20261225, '기독탄신일')] }),
      2027: envelope({ item: item(20270208, '설날') }),
    });
    const service = serviceWith(fake.fetch);

    await service.refresh();

    expect(fake.urls.map((url) => new URL(url).searchParams.get('solYear'))).toEqual(['2026', '2027']);
    expect(namesOf(service.year(2026))).toEqual([
      '2026-01-01 신정',
      '2026-02-17 설날',
      '2026-03-01 삼일절',
      '2026-05-05 어린이날',
      '2026-06-06 현충일',
      '2026-08-15 광복절',
      '2026-10-03 개천절',
      '2026-10-09 한글날',
      '2026-12-25 성탄절',
    ]);
    expect(namesOf(service.year(2027))).toContain('2027-02-08 설날');
    expect(service.year(2027).days).toHaveLength(9);
    // 받아 오지 않은 해는 바탕만
    expect(service.year(2030).days).toHaveLength(8);
  });

  test('the year rolls over by Korean time, not UTC', async () => {
    const fake = fakeFetch({ 2027: envelope(''), 2028: envelope('') });
    // 2026-12-31 16:00 UTC = 2027-01-01 01:00 KST
    await serviceWith(fake.fetch, Date.UTC(2026, 11, 31, 16)).refresh();

    expect(fake.urls.map((url) => new URL(url).searchParams.get('solYear'))).toEqual(['2027', '2028']);
  });

  test('a later successful fetch replaces that year: a cancelled temporary holiday disappears', async () => {
    let answer = envelope({ item: [item(20260217, '설날'), item(20260603, '임시공휴일')] });
    const service = serviceWith(fakeFetch({ 2026: () => answer, 2027: envelope({ item: item(20270208, '설날') }) }).fetch);
    await service.refresh();
    expect(namesOf(service.year(2026))).toContain('2026-06-03 임시공휴일');

    answer = envelope({ item: [item(20260217, '설날')] });
    await service.refresh();

    expect(namesOf(service.year(2026))).not.toContain('2026-06-03 임시공휴일');
    expect(namesOf(service.year(2026))).toContain('2026-02-17 설날');
    // 다른 해는 건드리지 않는다.
    expect(namesOf(service.year(2027))).toContain('2027-02-08 설날');
    expect(service.year(2026).days).toHaveLength(9);
  });

  test('a fetch that returns fewer days than the fixed ones still serves every fixed day', async () => {
    const service = serviceWith(fakeFetch({ 2026: envelope({ item: item(20260217, '설날') }), 2027: envelope('') }).fetch);

    await service.refresh();

    expect(service.year(2026).days.map((day) => day.date)).toEqual(
      ['2026-02-17', ...FIXED_2026.map((day) => day.date)].sort(),
    );
  });

  test('a failed fetch keeps what is stored, logs without the key, and does not stop the other year', async () => {
    let fail = false;
    const good = envelope({ item: [item(20260217, '설날')] });
    const fake = fakeFetch({
      2026: () => {
        if (fail) throw new TypeError(`fetch failed https://apis.data.go.kr/?serviceKey=${API_KEY}`);
        return good;
      },
      2027: envelope({ item: item(20270208, '설날') }),
    });
    const service = serviceWith(fake.fetch);
    await service.refresh();
    fail = true;
    logs = [];

    await expect(service.refresh()).resolves.toBeUndefined();

    expect(namesOf(service.year(2026))).toContain('2026-02-17 설날');
    expect(namesOf(service.year(2027))).toContain('2027-02-08 설날');
    expect(logs.filter((entry) => entry.level === 'warn')).toEqual([
      { level: 'warn', fields: { year: 2026, reason: 'request failed (TypeError)' }, message: 'holiday refresh failed; keeping stored data' },
    ]);
    expect(JSON.stringify(logs)).not.toContain('secret-key');
    expect(JSON.stringify(logs)).not.toContain('apis.data.go.kr');
  });

  test('a malformed or empty answer keeps what is stored', async () => {
    let answer: unknown = envelope({ item: [item(20260217, '설날')] });
    const service = serviceWith(fakeFetch({ 2026: () => answer, 2027: envelope('') }).fetch);
    await service.refresh();

    for (const next of [{ nonsense: true }, envelope('')]) {
      answer = next;
      await service.refresh();
      expect(namesOf(service.year(2026))).toContain('2026-02-17 설날');
    }
  });
});

describe('GET /holidays', () => {
  let ctx: TestContext;
  beforeEach(async () => {
    ctx = await createTestApp();
  });
  afterEach(async () => {
    await ctx.app.close();
  });

  test('needs a login, but not a team', async () => {
    const loner = await signupPersonal(ctx, 'U0000HOL1', 'holiday_1');

    expect((await call(ctx, 'GET', '/holidays?year=2026')).status).toBe(401);
    expect((await call(ctx, 'GET', '/holidays?year=2026', { token: 'nope' })).status).toBe(401);
    expect(dataOf(await call<HolidaysDto>(ctx, 'GET', '/holidays?year=2026', { token: loner.token }))).toEqual({
      year: 2026,
      days: FIXED_2026,
    });
  });

  test('includes stored days, sorted by date', async () => {
    const { token } = await signupPersonal(ctx, 'U0000HOL2', 'holiday_2');
    createHolidayRepository(ctx.db).replaceYear(2026, [{ date: '2026-09-25', name: '추석' }], 1);

    const days = dataOf(await call<HolidaysDto>(ctx, 'GET', '/holidays?year=2026', { token })).days;

    expect(days).toHaveLength(9);
    expect(days.map((day) => day.date)).toEqual([...days.map((day) => day.date)].sort());
    expect(days).toContainEqual({ date: '2026-09-25', name: '추석' });
  });

  test('rejects a missing or out-of-range year', async () => {
    const { token } = await signupPersonal(ctx, 'U0000HOL3', 'holiday_3');

    for (const query of ['', '?year=', '?year=abc', '?year=1999', '?year=2101', '?year=2026.5', '?year=20261']) {
      const res = await call(ctx, 'GET', `/holidays${query}`, { token });
      expect([query, res.status, errorCodeOf(res)]).toEqual([query, 400, 'VALIDATION']);
    }
    expect((await call(ctx, 'GET', '/holidays?year=2000', { token })).status).toBe(200);
    expect((await call(ctx, 'GET', '/holidays?year=2100', { token })).status).toBe(200);
  });
});
