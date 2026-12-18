import { describe, expect, it } from 'vitest';
import { paginateText, textWidth, wrapRows, type TextBlock } from './text-pages';

const block = (key: string, text: string, overhead = 20): TextBlock => ({ key, text, overhead });
const lines = (count: number): string => Array.from({ length: count }, (_, index) => `줄 ${index + 1}`).join('\n');

describe('wrapRows', () => {
  it('keeps short lines and folds long ones at the box width', () => {
    expect(wrapRows('가나\n다', 100).map((row) => row.text)).toEqual(['가나', '다']);
    const folded = wrapRows('가'.repeat(10), textWidth('가') * 4);
    expect(folded.map((row) => row.text)).toEqual(['가가가가', '가가가가', '가가']);
    expect(folded.map((row) => row.ends)).toEqual([false, false, true]);
  });

  it('keeps empty lines', () => {
    expect(wrapRows('가\n\n나', 100).map((row) => row.text)).toEqual(['가', '', '나']);
  });
});

describe('paginateText', () => {
  // 한 줄 18px
  const size = { width: 300, height: 200 };

  it('puts everything on one page when it fits', () => {
    const pages = paginateText([block('a', lines(3)), block('b', lines(2))], size);
    expect(pages).toEqual([
      [
        { key: 'a', text: lines(3), continued: false },
        { key: 'b', text: lines(2), continued: false },
      ],
    ]);
  });

  it('counts the taller overhead of a block that starts a page', () => {
    // 쪽 안에서는 20, 쪽의 첫 덩어리일 때는 92(머리가 다시 그려진다): (200 - 92) / 18 = 6줄
    const pages = paginateText([block('a', lines(8)), { ...block('b', lines(8)), freshOverhead: 92 }], size);
    expect(pages.map((page) => page.map((part) => [part.key, part.text.split('\n').length]))).toEqual([
      [['a', 8]],
      [['b', 6]],
      [['b', 2]],
    ]);
  });

  it('moves a block that does not fit to the next page', () => {
    const pages = paginateText([block('a', lines(8)), block('b', lines(5))], size);
    expect(pages.map((page) => page.map((part) => part.key))).toEqual([['a'], ['b']]);
  });

  it('splits a block taller than a page and loses no line', () => {
    const text = lines(25);
    const pages = paginateText([block('a', text)], size);
    expect(pages.length).toBe(3);
    expect(pages.flat().map((part) => part.continued)).toEqual([false, true, true]);
    expect(pages.flat().map((part) => part.text).join('\n')).toBe(text);
  });

  it('joins folded rows back without adding line breaks', () => {
    const text = '가'.repeat(400);
    const pages = paginateText([block('a', text)], size);
    expect(pages.flat().map((part) => part.text).join('')).toBe(text);
    expect(pages.flat().every((part) => !part.text.includes('\n'))).toBe(true);
  });

  it('skips empty blocks and still returns one page', () => {
    expect(paginateText([block('a', ''), block('b', ' \n')], size)).toEqual([[]]);
  });

  it('never loops when the box is smaller than one line', () => {
    const pages = paginateText([block('a', lines(3))], { width: 300, height: 10 });
    expect(pages.flat().map((part) => part.text).join('\n')).toBe(lines(3));
  });
});
