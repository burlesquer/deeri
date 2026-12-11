import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { TEAM_SEARCH_PAGE_SIZE, type TeamSearchResult } from '@deeri/shared';
import {
  call,
  createTeamWithAdmin,
  createTestApp,
  dataOf,
  errorCodeOf,
  type TestContext,
} from './helpers/testApp.js';

const TEAM_COUNT = 13;

/**
 * 팀 13개. 이름에 넣은 꼬리표로 일치 개수를 고른다:
 * "nomatch" 0, "sq01" 1, "six" 6, "seven" 7, "sq" 13. 12번과 13번은 이름이 같다(정렬 동률).
 */
function nameOf(index: number): string {
  const number = String(Math.min(index, TEAM_COUNT - 1)).padStart(2, '0');
  return `sq${number}${index <= 6 ? ' six' : ''}${index <= 7 ? ' seven' : ''}`;
}

describe('GET /teams/search paging', () => {
  let ctx: TestContext;
  let token = '';
  const created: { id: string; name: string; code: string }[] = [];

  const search = (q: string, page?: number | string) =>
    call<TeamSearchResult>(
      ctx,
      'GET',
      `/teams/search?q=${encodeURIComponent(q)}${page === undefined ? '' : `&page=${page}`}`,
      { token },
    );
  const pageOf = async (q: string, page?: number | string) => dataOf(await search(q, page));

  beforeAll(async () => {
    ctx = await createTestApp();
    for (let index = TEAM_COUNT; index >= 1; index -= 1) {
      const suffix = String(index).padStart(2, '0');
      const { team, admin } = await createTeamWithAdmin(
        ctx,
        `U00000T${suffix}`,
        `admin_${suffix}`,
        nameOf(index),
      );
      created.push({ id: team.id, name: team.name, code: team.code });
      token = admin.token;
    }
  }, 120_000);
  afterAll(async () => {
    await ctx.app.close();
  });

  test('the page size comes from the shared contract', () => {
    expect(TEAM_SEARCH_PAGE_SIZE).toBe(6);
  });

  test('no matches: one empty page', async () => {
    expect(await pageOf('nomatch')).toEqual({
      items: [],
      total: 0,
      page: 1,
      pageSize: TEAM_SEARCH_PAGE_SIZE,
      pageCount: 1,
    });
  });

  test('one match', async () => {
    const result = await pageOf('sq01');

    expect(result).toMatchObject({ total: 1, page: 1, pageSize: 6, pageCount: 1 });
    expect(result.items.map((t) => t.name)).toEqual(['sq01 six seven']);
  });

  test('exactly one full page', async () => {
    const result = await pageOf('six');

    expect(result).toMatchObject({ total: 6, page: 1, pageCount: 1 });
    expect(result.items).toHaveLength(6);
  });

  test('one more than a page spills onto page 2', async () => {
    const first = await pageOf('seven');
    const second = await pageOf('seven', 2);

    expect(first).toMatchObject({ total: 7, page: 1, pageCount: 2 });
    expect(first.items).toHaveLength(6);
    expect(second).toMatchObject({ total: 7, page: 2, pageCount: 2 });
    expect(second.items.map((t) => t.name)).toEqual(['sq07 seven']);
  });

  test('13 matches make three pages of 6, 6 and 1; page defaults to 1', async () => {
    const pages = [await pageOf('sq'), await pageOf('sq', 2), await pageOf('sq', 3)];

    expect(pages.map((p) => p.items.length)).toEqual([6, 6, 1]);
    expect(pages.map((p) => p.page)).toEqual([1, 2, 3]);
    for (const page of pages) expect(page).toMatchObject({ total: 13, pageSize: 6, pageCount: 3 });
    expect(await pageOf('sq', 1)).toEqual(pages[0]);
  });

  test('order is by name then id, so pages never overlap or shuffle', async () => {
    const walk = async () =>
      [await pageOf('sq'), await pageOf('sq', 2), await pageOf('sq', 3)].flatMap((p) => p.items);
    const expected = [...created]
      .sort((a, b) => (a.name === b.name ? (a.id < b.id ? -1 : 1) : a.name < b.name ? -1 : 1))
      .map((t) => t.id);

    const ids = (await walk()).map((t) => t.id);

    expect(ids).toEqual(expected);
    expect(new Set(ids).size).toBe(TEAM_COUNT);
    expect((await walk()).map((t) => t.id)).toEqual(ids);
    expect(created.filter((t) => t.name === 'sq12')).toHaveLength(2);
  });

  test('a page past the end is clamped to the last page', async () => {
    const last = await pageOf('sq', 3);

    expect(await pageOf('sq', 4)).toEqual(last);
    expect(await pageOf('sq', 9999)).toEqual(last);
    expect(await pageOf('nomatch', 5)).toMatchObject({ items: [], total: 0, page: 1, pageCount: 1 });
  });

  test('every page carries masked codes only', async () => {
    const pages = [await pageOf('sq'), await pageOf('sq', 2), await pageOf('sq', 3)];
    const body = JSON.stringify(pages);

    for (const item of pages.flatMap((p) => p.items)) {
      const team = created.find((t) => t.id === item.id);
      expect(item.maskedCode).toBe(`${team?.code.slice(0, 2)}****`);
      expect(Object.keys(item).sort()).toEqual(['department', 'id', 'maskedCode', 'memberCount', 'name']);
    }
    for (const team of created) expect(body).not.toContain(team.code);
  });

  test.each(['0', '-1', 'abc', '1.5', '10001'])('page=%s is a VALIDATION error', async (page) => {
    const res = await search('sq', page);

    expect(res.status).toBe(400);
    expect(errorCodeOf(res)).toBe('VALIDATION');
  });
});
