import { PNG } from 'pngjs';
import type { MockItem } from './items.js';

/**
 * 이용내역 화면처럼 생긴 표 그림을 만든다(지어낸 캡처용). 글꼴을 쓰지 않으므로
 * 날짜와 금액은 작은 숫자 글리프로, 가맹점 이름은 회색 막대로 그린다.
 */
const WIDTH = 900;
const MARGIN = 40;
const HEADER_HEIGHT = 110;
const ROW_HEIGHT = 34;
const MIN_ROWS = 14;
const FOOTER_HEIGHT = 240;
const GLYPH_SCALE = 3;
const GLYPH_WIDTH = 3;
const GLYPH_GAP = 1;

type Rgb = readonly [number, number, number];
const WHITE: Rgb = [255, 255, 255];
const NAVY: Rgb = [24, 58, 110];
const LINE: Rgb = [214, 219, 226];
const STRIPE: Rgb = [246, 248, 251];
const INK: Rgb = [40, 44, 52];
const BAR: Rgb = [150, 158, 170];

const GLYPHS: Readonly<Record<string, readonly string[]>> = {
  '0': ['111', '101', '101', '101', '111'],
  '1': ['010', '110', '010', '010', '111'],
  '2': ['111', '001', '111', '100', '111'],
  '3': ['111', '001', '111', '001', '111'],
  '4': ['101', '101', '111', '001', '001'],
  '5': ['111', '100', '111', '001', '111'],
  '6': ['111', '100', '111', '101', '111'],
  '7': ['111', '001', '001', '001', '001'],
  '8': ['111', '101', '111', '101', '111'],
  '9': ['111', '101', '111', '001', '111'],
  '-': ['000', '000', '111', '000', '000'],
  ',': ['000', '000', '000', '010', '100'],
};

function fillRect(image: PNG, x: number, y: number, width: number, height: number, [r, g, b]: Rgb): void {
  const right = Math.min(image.width, x + width);
  const bottom = Math.min(image.height, y + height);
  for (let py = Math.max(0, y); py < bottom; py += 1) {
    for (let px = Math.max(0, x); px < right; px += 1) {
      const offset = (py * image.width + px) * 4;
      image.data[offset] = r;
      image.data[offset + 1] = g;
      image.data[offset + 2] = b;
      image.data[offset + 3] = 255;
    }
  }
}

const textWidth = (text: string): number => text.length * (GLYPH_WIDTH + GLYPH_GAP) * GLYPH_SCALE;

function drawText(image: PNG, text: string, x: number, y: number, color: Rgb): void {
  [...text].forEach((char, index) => {
    const glyph = GLYPHS[char];
    if (!glyph) return;
    const left = x + index * (GLYPH_WIDTH + GLYPH_GAP) * GLYPH_SCALE;
    glyph.forEach((row, rowIndex) => {
      [...row].forEach((bit, column) => {
        if (bit !== '1') return;
        fillRect(image, left + column * GLYPH_SCALE, y + rowIndex * GLYPH_SCALE, GLYPH_SCALE, GLYPH_SCALE, color);
      });
    });
  });
}

const withCommas = (amount: number): string => String(amount).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

/** 한 달 내역을 표로 그린 PNG. 내역이 없어도 빈 표가 나온다. */
export function statementPng(items: readonly MockItem[]): Buffer {
  const rows = Math.max(MIN_ROWS, items.length + 1);
  const image = new PNG({ width: WIDTH, height: HEADER_HEIGHT + rows * ROW_HEIGHT + FOOTER_HEIGHT });
  fillRect(image, 0, 0, image.width, image.height, WHITE);
  fillRect(image, 0, 0, image.width, 64, NAVY);
  fillRect(image, MARGIN, 22, 220, 20, WHITE);
  fillRect(image, MARGIN, HEADER_HEIGHT - 26, 120, 12, BAR);
  fillRect(image, MARGIN, HEADER_HEIGHT - 2, image.width - MARGIN * 2, 2, NAVY);

  const amountRight = image.width - MARGIN - 12;
  items.forEach((item, index) => {
    const top = HEADER_HEIGHT + index * ROW_HEIGHT;
    if (index % 2 === 1) fillRect(image, MARGIN, top, image.width - MARGIN * 2, ROW_HEIGHT, STRIPE);
    drawText(image, item.date, MARGIN + 12, top + 10, INK);
    // 가맹점 이름 자리: 글자 수에 비례하는 막대
    fillRect(image, MARGIN + 190, top + 11, Math.min(360, 40 + item.merchant.length * 22), 12, BAR);
    const amount = withCommas(item.amount);
    drawText(image, amount, amountRight - textWidth(amount), top + 10, INK);
    fillRect(image, MARGIN, top + ROW_HEIGHT - 1, image.width - MARGIN * 2, 1, LINE);
  });

  // 합계 줄
  const totalTop = HEADER_HEIGHT + rows * ROW_HEIGHT;
  const total = withCommas(items.reduce((sum, item) => sum + item.amount, 0));
  fillRect(image, MARGIN, totalTop, image.width - MARGIN * 2, 2, NAVY);
  fillRect(image, MARGIN + 12, totalTop + 22, 90, 14, INK);
  drawText(image, total, amountRight - textWidth(total), totalTop + 20, NAVY);
  return PNG.sync.write(image);
}
