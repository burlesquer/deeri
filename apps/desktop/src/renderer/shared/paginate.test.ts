import { describe, expect, it } from 'vitest';
import { paginate } from './paginate';

const SIZE = 8;
const list = (count: number): number[] => Array.from({ length: count }, (_, index) => index + 1);

describe('paginate', () => {
  it('gives one empty page for an empty list', () => {
    expect(paginate([], 1, SIZE)).toEqual({ items: [], page: 1, pageCount: 1 });
    expect(paginate([], 5, SIZE)).toEqual({ items: [], page: 1, pageCount: 1 });
  });

  it('keeps fewer items than a page on one page', () => {
    expect(paginate(list(3), 1, SIZE)).toEqual({ items: [1, 2, 3], page: 1, pageCount: 1 });
  });

  it('fits exactly 8 items on one page', () => {
    expect(paginate(list(8), 1, SIZE)).toEqual({ items: list(8), page: 1, pageCount: 1 });
  });

  it('puts the 9th item alone on a second page', () => {
    expect(paginate(list(9), 1, SIZE)).toEqual({ items: list(8), page: 1, pageCount: 2 });
    expect(paginate(list(9), 2, SIZE)).toEqual({ items: [9], page: 2, pageCount: 2 });
  });

  it('splits 20 items into 8, 8 and 4', () => {
    expect(paginate(list(20), 1, SIZE).pageCount).toBe(3);
    expect(paginate(list(20), 2, SIZE).items).toEqual([9, 10, 11, 12, 13, 14, 15, 16]);
    expect(paginate(list(20), 3, SIZE).items).toEqual([17, 18, 19, 20]);
  });

  it('splits 100 items into 13 pages with 4 on the last', () => {
    const last = paginate(list(100), 13, SIZE);

    expect(last).toEqual({ items: [97, 98, 99, 100], page: 13, pageCount: 13 });
  });

  it('always keeps the first item (the admin) on page 1', () => {
    for (const count of [1, 8, 9, 20, 100]) {
      expect(paginate(list(count), 1, SIZE).items[0]).toBe(1);
    }
  });

  it('clamps to the last page after the list shrinks', () => {
    // 3쪽을 보던 중 20명이 9명으로 줄면 빈 쪽이 아니라 2쪽을 보여 준다.
    expect(paginate(list(9), 3, SIZE)).toEqual({ items: [9], page: 2, pageCount: 2 });
    expect(paginate(list(8), 3, SIZE)).toEqual({ items: list(8), page: 1, pageCount: 1 });
  });

  it('clamps pages below 1 and non-integer or non-finite pages', () => {
    expect(paginate(list(20), 0, SIZE).page).toBe(1);
    expect(paginate(list(20), -4, SIZE).page).toBe(1);
    expect(paginate(list(20), 2.9, SIZE).page).toBe(2);
    expect(paginate(list(20), Number.NaN, SIZE).page).toBe(1);
    expect(paginate(list(20), Number.POSITIVE_INFINITY, SIZE).page).toBe(1);
  });

  it('does not mutate or reorder the source list', () => {
    const source = Object.freeze(list(20));

    paginate(source, 2, SIZE);

    expect(source).toEqual(list(20));
  });
});
