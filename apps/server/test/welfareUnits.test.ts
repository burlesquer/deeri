import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { PNG } from 'pngjs';
import { loadConfig } from '../src/config.js';
import {
  creditFor,
  daysLeftIn,
  monthBalanceOf,
  prevBalanceOf,
  summaryOf,
  type BalanceSources,
} from '../src/features/welfare/balance.js';
import { createCaptureStore } from '../src/features/welfare/captureStore.js';
import {
  addMonths,
  assertMonthAllowed,
  currentMonth,
  daysInMonth,
  firstDay,
  isRealDate,
  kstTime,
  lastDay,
  minAllowedDate,
  minAllowedMonth,
  monthOf,
  monthPaging,
  monthsBetween,
  resolveRange,
  today,
} from '../src/features/welfare/dates.js';
import {
  buildLedger,
  displayWidth,
  ledgerCard,
  ledgerFileName,
  ledgerSheetName,
  maskedCard,
} from '../src/features/welfare/ledger.js';
import { blockedMessage, briefingMessage, captureMessage, newItemsMessage, won } from '../src/features/welfare/messages.js';
import { dueJobs, type JobName } from '../src/features/welfare/schedule.js';
import { createSecretBox } from '../src/features/welfare/secretBox.js';
import { drawSignature, isSignatureTooLong, thicknessFor } from '../src/features/welfare/signature.js';
import { capturesDirFor, resolveWelfareKey } from '../src/features/welfare/welfareKey.js';
import { pngHeaderOnly, readWorkbook, solidPng } from './helpers/testApp.js';
import {
  endsLikePng,
  isAcceptableCaptureSize,
  readPngSize,
  readPngSizeFromBase64,
} from '../src/features/welfare/pngHeader.js';

/** KST 시각을 epoch ms로 */
const kst = (y: number, m: number, d: number, h = 12, min = 0) => Date.UTC(y, m - 1, d, h - 9, min);

describe('welfare dates (KST)', () => {
  test('today follows Korean time, not UTC', () => {
    expect(today(Date.UTC(2026, 0, 31, 14, 59))).toBe('2026-01-31');
    expect(today(Date.UTC(2026, 0, 31, 15, 0))).toBe('2026-02-01');
    expect(kstTime(Date.UTC(2026, 0, 31, 15, 30))).toEqual({ date: '2026-02-01', hour: 0, minute: 30 });
  });

  test('month helpers: month of a date, first and last day, days in month', () => {
    expect(monthOf('2026-02-17')).toBe('2026-02');
    expect(currentMonth(kst(2026, 6, 15))).toBe('2026-06');
    expect(firstDay('2026-02')).toBe('2026-02-01');
    expect(lastDay('2026-02')).toBe('2026-02-28');
    expect(lastDay('2028-02')).toBe('2028-02-29');
    expect(daysInMonth('2026-12')).toBe(31);
  });

  test('addMonths crosses year boundaries in both directions', () => {
    expect(addMonths('2026-01', -1)).toBe('2025-12');
    expect(addMonths('2025-12', 1)).toBe('2026-01');
    expect(addMonths('2026-06', -18)).toBe('2024-12');
    expect(addMonths('2026-06', 0)).toBe('2026-06');
    expect(monthsBetween('2025-11', '2026-02')).toEqual(['2025-11', '2025-12', '2026-01', '2026-02']);
    expect(monthsBetween('2026-03', '2026-02')).toEqual([]);
  });

  test('the earliest allowed date is January 1 of last year', () => {
    expect(minAllowedDate(kst(2026, 6, 15))).toBe('2025-01-01');
    expect(minAllowedMonth(kst(2026, 6, 15))).toBe('2025-01');
    expect(minAllowedDate(kst(2027, 1, 1, 0, 0))).toBe('2026-01-01');
  });

  test('isRealDate rejects days the month does not have', () => {
    expect(isRealDate('2026-02-28')).toBe(true);
    expect(isRealDate('2026-02-30')).toBe(false);
    expect(isRealDate('2026-04-31')).toBe(false);
  });

  test('resolveRange defaults to the first of this month through today', () => {
    const now = kst(2026, 6, 15);
    expect(resolveRange(now, {})).toEqual({ from: '2026-06-01', to: '2026-06-15' });
    expect(resolveRange(now, { to: '2026-03-20' })).toEqual({ from: '2026-03-01', to: '2026-03-20' });
    expect(resolveRange(now, { from: '2025-01-01' })).toEqual({ from: '2025-01-01', to: '2026-06-15' });
  });

  test('resolveRange rejects reversed, future, too-old and impossible dates', () => {
    const now = kst(2026, 6, 15);
    expect(() => resolveRange(now, { from: '2026-06-10', to: '2026-06-09' })).toThrow();
    expect(() => resolveRange(now, { to: '2026-06-16' })).toThrow();
    expect(() => resolveRange(now, { from: '2024-12-31' })).toThrow();
    expect(() => resolveRange(now, { from: '2026-02-30', to: '2026-03-02' })).toThrow();
  });

  test('months are allowed from last January through this month, with paging flags to match', () => {
    const now = kst(2026, 6, 15);
    expect(() => assertMonthAllowed(now, '2025-01')).not.toThrow();
    expect(() => assertMonthAllowed(now, '2026-06')).not.toThrow();
    expect(() => assertMonthAllowed(now, '2024-12')).toThrow();
    expect(() => assertMonthAllowed(now, '2026-07')).toThrow();
    expect(monthPaging(now, '2025-01')).toEqual({ hasPrev: false, hasNext: true });
    expect(monthPaging(now, '2026-06')).toEqual({ hasPrev: true, hasNext: false });
    expect(monthPaging(now, '2026-01')).toEqual({ hasPrev: true, hasNext: true });
  });
});

describe('welfare balance math', () => {
  const sources = (overrides: Partial<BalanceSources> & { used?: Record<string, number> }): BalanceSources => ({
    anchor: null,
    creditOf: () => 300_000,
    usedOf: (month) => overrides.used?.[month] ?? 0,
    ...overrides,
  });

  test('without an entered balance the previous balance is 0', () => {
    expect(prevBalanceOf('2026-06', sources({}))).toBe(0);
  });

  test('the entered amount is the previous balance of the month it was entered in', () => {
    const s = sources({ anchor: { month: '2026-04', amount: 50_000 } });
    expect(prevBalanceOf('2026-04', s)).toBe(50_000);
    expect(prevBalanceOf('2026-03', s)).toBe(0);
  });

  test('a negative entered amount is kept and rolls forward like any other', () => {
    const s = sources({ anchor: { month: '2026-04', amount: -12_300 }, used: { '2026-04': 100_000 } });
    expect(prevBalanceOf('2026-04', s)).toBe(-12_300);
    expect(prevBalanceOf('2026-05', s)).toBe(187_700);
    expect(monthBalanceOf('2026-04', s)).toMatchObject({ availableAmount: 287_700, remainingAmount: 187_700, usedPercent: 35 });
  });

  test('later months roll forward: previous + credit - used, month by month', () => {
    const s = sources({
      anchor: { month: '2026-04', amount: 50_000 },
      used: { '2026-04': 120_000, '2026-05': 400_000 },
    });
    expect(prevBalanceOf('2026-05', s)).toBe(230_000);
    expect(prevBalanceOf('2026-06', s)).toBe(130_000);
  });

  test('each month uses the credit that applied in that month', () => {
    const s = sources({
      anchor: { month: '2026-04', amount: 0 },
      creditOf: (month) => (month >= '2026-05' ? 500_000 : 300_000),
    });
    expect(prevBalanceOf('2026-06', s)).toBe(800_000);
    expect(monthBalanceOf('2026-06', s).availableAmount).toBe(1_300_000);
  });

  test('month balance: available, remaining and rounded percent', () => {
    const balance = monthBalanceOf(
      '2026-06',
      sources({ anchor: { month: '2026-06', amount: 100_000 }, used: { '2026-06': 133_333 } }),
    );
    expect(balance).toEqual({
      month: '2026-06',
      prevBalance: 100_000,
      monthlyCredit: 300_000,
      availableAmount: 400_000,
      usedAmount: 133_333,
      remainingAmount: 266_667,
      usedPercent: 33,
    });
  });

  test('percent is 100 when nothing is available but something was spent, and 0 when nothing was spent', () => {
    const balance = monthBalanceOf('2026-06', sources({ creditOf: () => 0, used: { '2026-06': 5_000 } }));
    expect(balance.usedPercent).toBe(100);
    expect(monthBalanceOf('2026-06', sources({ creditOf: () => 0 })).usedPercent).toBe(0);
    expect(balance.remainingAmount).toBe(-5_000);
  });

  test('days left include today and never drop below 1', () => {
    expect(daysLeftIn('2026-06-15')).toBe(16);
    expect(daysLeftIn('2026-06-30')).toBe(1);
    expect(daysLeftIn('2026-06-01')).toBe(30);
  });

  test('summary covers the first of the month through today and floors the daily budget', () => {
    const summary = summaryOf('2026-06-15', sources({ used: { '2026-06': 100_000 } }));
    expect(summary).toMatchObject({
      month: '2026-06',
      from: '2026-06-01',
      to: '2026-06-15',
      availableAmount: 300_000,
      usedAmount: 100_000,
      remainingAmount: 200_000,
      daysLeft: 16,
      dailyBudget: 12_500,
    });
    expect(summaryOf('2026-06-28', sources({ used: { '2026-06': 100_000 } })).dailyBudget).toBe(66_666);
  });

  test('credit for a month is the latest entry at or before it, else the default', () => {
    const history = [
      { effectiveMonth: '2026-03', amount: 200_000 },
      { effectiveMonth: '2026-05', amount: 500_000 },
    ];
    expect(creditFor('2026-02', history, 300_000)).toBe(300_000);
    expect(creditFor('2026-03', history, 300_000)).toBe(200_000);
    expect(creditFor('2026-04', history, 300_000)).toBe(200_000);
    expect(creditFor('2026-12', history, 300_000)).toBe(500_000);
  });
});

describe('welfare secret box', () => {
  const box = createSecretBox(Buffer.alloc(32, 1));

  test('round-trips text and never stores it in the clear', () => {
    const stored = box.encrypt('xoxb-토큰-123', 'team-1');

    expect(stored).toMatch(/^v2:[^:]+:[^:]+:[^:]*$/);
    expect(stored).not.toContain('xoxb');
    expect(box.decrypt(stored, 'team-1')).toBe('xoxb-토큰-123');
  });

  test('the same text encrypts differently each time (random IV)', () => {
    expect(box.encrypt('same', 'team-1')).not.toBe(box.encrypt('same', 'team-1'));
  });

  test('a ciphertext is bound to its owner: it does not decrypt under another team id', () => {
    const stored = box.encrypt('xoxb-secret', 'team-1');

    expect(() => box.decrypt(stored, 'team-2')).toThrow();
    expect(() => box.decrypt(stored, '')).toThrow();
  });

  test('a tampered value, another key or another format fails to decrypt', () => {
    const stored = box.encrypt('secret', 'team-1');
    const [version, iv, tag, ciphertext] = stored.split(':');
    const flipped = Buffer.from(String(ciphertext), 'base64');
    flipped[0] = (flipped[0] ?? 0) ^ 1;

    expect(() => box.decrypt([version, iv, tag, flipped.toString('base64')].join(':'), 'team-1')).toThrow();
    expect(() => createSecretBox(Buffer.alloc(32, 2)).decrypt(stored, 'team-1')).toThrow();
    expect(() => box.decrypt(['v1', iv, tag, ciphertext].join(':'), 'team-1')).toThrow();
    expect(() => box.decrypt('plain', 'team-1')).toThrow();
    expect(() => box.decrypt(`v2:${Buffer.alloc(3).toString('base64')}:${tag}:${ciphertext}`, 'team-1')).toThrow();
  });

  test('refuses a key that is not 32 bytes', () => {
    expect(() => createSecretBox(Buffer.alloc(16))).toThrow(/32 bytes/);
  });
});

describe('welfare config and key rules', () => {
  const DEV = { ALLOW_DEV_SENDER: '1' };
  const KEY = Buffer.alloc(32, 9).toString('base64');
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'deeri-key-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  test('production refuses to start without WELFARE_SECRET_KEY, in both languages', () => {
    const env = { NODE_ENV: 'production', SLACK_BOT_TOKEN: 'xoxb-x' };

    expect(() => loadConfig(env)).toThrow(/WELFARE_SECRET_KEY/);
    expect(() => loadConfig(env)).toThrow(/복리후생비/);
    expect(loadConfig({ ...env, WELFARE_SECRET_KEY: KEY }).welfareSecretKey).toEqual(Buffer.alloc(32, 9));
  });

  test('a key that is not 32 bytes is rejected without echoing it', () => {
    const bad = Buffer.alloc(16, 9).toString('base64');
    expect(() => loadConfig({ ...DEV, WELFARE_SECRET_KEY: bad })).toThrow(/32 bytes/);
    expect(() => loadConfig({ ...DEV, WELFARE_SECRET_KEY: bad })).not.toThrow(new RegExp(bad));
  });

  test('a configured key wins and writes nothing', () => {
    const warnings: string[] = [];
    const configured = Buffer.alloc(32, 3);

    const key = resolveWelfareKey(
      { databasePath: join(dir, 'db.sqlite'), welfareSecretKey: configured },
      (m) => warnings.push(m),
    );

    expect(key).toBe(configured);
    expect(warnings).toEqual([]);
  });

  test('development generates a key file once, warns, and reuses it afterwards', () => {
    const warnings: string[] = [];
    const config = { databasePath: join(dir, 'db.sqlite'), welfareSecretKey: undefined };

    const first = resolveWelfareKey(config, (m) => warnings.push(m));
    const second = resolveWelfareKey(config, (m) => warnings.push(m));

    expect(first).toHaveLength(32);
    expect(second).toEqual(first);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(/development-only/);
    expect(warnings[0]).not.toContain(first.toString('base64'));
    expect(readFileSync(join(dir, 'welfare.key'), 'utf8').trim()).toBe(first.toString('base64'));
  });

  test('a damaged key file stops startup instead of silently replacing the key', () => {
    writeFileSync(join(dir, 'welfare.key'), 'not-a-key');
    expect(() =>
      resolveWelfareKey({ databasePath: join(dir, 'db.sqlite'), welfareSecretKey: undefined }, () => undefined),
    ).toThrow(/welfare\.key/);
  });

  test('an in-memory database gets a throwaway key and captures live next to a file database', () => {
    const key = resolveWelfareKey({ databasePath: ':memory:', welfareSecretKey: undefined }, () => undefined);
    expect(key).toHaveLength(32);
    expect(capturesDirFor(join(dir, 'db.sqlite'))).toBe(join(dir, 'welfare', 'captures'));
  });
});

describe('welfare schedule (what is due)', () => {
  const none = () => false;
  const names = (now: number, hasRun: (job: JobName, key: string) => boolean = none) =>
    dueJobs(now, hasRun).map((due) => `${due.job}:${due.runKey}`);

  test('before 09:30 only the daily purge is due', () => {
    expect(names(kst(2026, 6, 15, 9, 29))).toEqual(['purge:2026-06-15']);
    expect(names(kst(2026, 6, 15, 0, 0))).toEqual(['purge:2026-06-15']);
  });

  test('from 09:30 the briefing is due once per day', () => {
    expect(names(kst(2026, 6, 15, 9, 30))).toEqual(['purge:2026-06-15', 'briefing:2026-06-15']);
    const ran = new Set(['purge:2026-06-15', 'briefing:2026-06-15']);
    expect(names(kst(2026, 6, 15, 9, 31), (job, key) => ran.has(`${job}:${key}`))).toEqual([]);
    expect(names(kst(2026, 6, 16, 9, 31), (job, key) => ran.has(`${job}:${key}`))).toEqual([
      'purge:2026-06-16',
      'briefing:2026-06-16',
    ]);
  });

  test('a server started late in the day still catches up on the briefing', () => {
    expect(names(kst(2026, 6, 1, 17, 5))).toEqual(['purge:2026-06-01', 'briefing:2026-06-01']);
  });

  test('the server no longer schedules collection or capture (each PC does that)', () => {
    const all = [0, 9, 10, 13, 23].flatMap((hour) => names(kst(2026, 6, 1, hour, 59)));
    expect(new Set(all.map((name) => name.split(':')[0]))).toEqual(new Set(['purge', 'briefing']));
  });
});

describe('welfare 슬랙 messages', () => {
  test('amounts use thousands separators', () => {
    expect(won(0)).toBe('0원');
    expect(won(1234567)).toBe('1,234,567원');
    expect(won(-5000)).toBe('-5,000원');
  });

  test('morning briefing shows an overspent previous balance with its minus sign', () => {
    const text = briefingMessage('민수', {
      month: '2026-06',
      from: '2026-06-01',
      to: '2026-06-15',
      prevBalance: -12_300,
      monthlyCredit: 300_000,
      availableAmount: 287_700,
      usedAmount: 0,
      usedPercent: 0,
      remainingAmount: 287_700,
      daysLeft: 16,
      dailyBudget: 17_981,
    });

    expect(text).toContain('전월잔액 -12,300원 + 이번달 크레딧 300,000원');
    expect(text).toContain('사용가능금액: 287,700원');
  });

  test('morning briefing follows the old bot format', () => {
    const text = briefingMessage('민수', {
      month: '2026-06',
      from: '2026-06-01',
      to: '2026-06-15',
      prevBalance: 50_000,
      monthlyCredit: 300_000,
      availableAmount: 350_000,
      usedAmount: 120_500,
      usedPercent: 34,
      remainingAmount: 229_500,
      daysLeft: 16,
      dailyBudget: 14_343,
    });

    expect(text).toBe(
      [
        '☀️ 좋은 아침, 민수님! 6월 법인카드 브리핑',
        '기간: 2026.06.01 ~ 2026.06.15',
        '',
        '💳 사용가능금액: 350,000원',
        '   └ 전월잔액 50,000원 + 이번달 크레딧 300,000원',
        '💸 현재 사용금액: 120,500원 (34%)',
        '💰 남은 잔액: 229,500원',
        '',
        '📅 6월 남은 일수: 16일',
        '💡 일평균 사용 가능: 14,343원',
      ].join('\n'),
    );
  });

  test('new-items update lists the change, the new items and the whole month', () => {
    const lunch = { date: '2026-06-15', merchant: ' 김밥천국 ', amount: 8_000 };
    const coffee = { date: '2026-06-14', merchant: '카페', amount: 4_500 };

    const text = newItemsMessage({
      from: '2026-06-01',
      to: '2026-06-15',
      previousTotal: 4_500,
      total: 12_500,
      remainingAmount: 287_500,
      newItems: [lunch],
      items: [lunch, coffee],
    });

    expect(text).toBe(
      [
        '💳 6월 법인카드 이용내역 업데이트',
        '',
        '기간: 2026.06.01 ~ 2026.06.15',
        '사용금액: 4,500원 → 12,500원 (+8,000원)',
        '잔여 복리후생비: 287,500원',
        '',
        '📌 신규 내역',
        '',
        '2026-06-15 김밥천국 8,000원',
        '',
        '📋 전체 내역',
        '',
        '2026-06-15 김밥천국 8,000원',
        '2026-06-14 카페 4,500원',
      ].join('\n'),
    );
  });

  test('a drop in the total is shown with a minus sign', () => {
    const text = newItemsMessage({
      from: '2026-06-01',
      to: '2026-06-15',
      previousTotal: 10_000,
      total: 7_000,
      remainingAmount: 0,
      newItems: [],
      items: [],
    });
    expect(text).toContain('사용금액: 10,000원 → 7,000원 (-3,000원)');
    expect(text).not.toContain('📌');
    expect(text).not.toContain('📋');
  });

  test('the blocked notice tells the user where to re-verify', () => {
    expect(blockedMessage()).toBe(
      '⚠️ 우리카드 로그인에 3번 실패해 복리후생비 수집을 멈췄습니다. Deeri 앱 > 복리후생비 > 계정에서 재인증해 주세요.',
    );
  });

  test('capture notice names the year and month', () => {
    expect(captureMessage('2026-05')).toBe(
      '📸 2026년 5월 법인카드 이용내역 최종 캡처가 준비됐습니다. Deeri 앱 > 복리후생비 > 사용내역 > 캡처에서 확인하고 서명해 주세요.',
    );
  });
});

describe('welfare signature drawing', () => {
  const pixel = (png: Buffer, x: number, y: number) => {
    const image = PNG.sync.read(png);
    const offset = (y * image.width + x) * 4;
    return [...image.data.subarray(offset, offset + 4)];
  };
  const WHITE = [255, 255, 255, 255];

  test('thickness scales with the image width and is at least 3px', () => {
    expect(thicknessFor(600)).toBe(3);
    expect(thicknessFor(1500)).toBe(5);
    expect(thicknessFor(3000)).toBe(10);
  });

  test('connects consecutive points with dark ink and leaves the rest untouched', () => {
    const signed = drawSignature(solidPng(101, 51), [
      [
        { x: 0.1, y: 0.5 },
        { x: 0.9, y: 0.5 },
      ],
    ]);

    expect(pixel(signed, 50, 25)).not.toEqual(WHITE);
    expect(pixel(signed, 50, 25)[0]).toBeLessThan(60);
    expect(pixel(signed, 50, 26)).not.toEqual(WHITE);
    expect(pixel(signed, 50, 5)).toEqual(WHITE);
    expect(pixel(signed, 2, 25)).toEqual(WHITE);
    expect(PNG.sync.read(signed)).toMatchObject({ width: 101, height: 51 });
  });

  test('a single-point stroke is a dot, even in a corner', () => {
    const signed = drawSignature(solidPng(101, 51), [[{ x: 0.5, y: 0.5 }], [{ x: 1, y: 1 }]]);

    expect(pixel(signed, 50, 25)).not.toEqual(WHITE);
    expect(pixel(signed, 100, 50)).not.toEqual(WHITE);
    expect(pixel(signed, 60, 25)).toEqual(WHITE);
  });

  test('an absurdly long scribble is detected from the image size alone, without decoding', () => {
    const zigzag = Array.from({ length: 2000 }, (_, i) => ({ x: i % 2, y: (i % 3) / 2 }));
    const line = [
      { x: 0.1, y: 0.5 },
      { x: 0.9, y: 0.5 },
    ];

    expect(isSignatureTooLong([zigzag], { width: 60, height: 40 })).toBe(true);
    expect(isSignatureTooLong([line, line], { width: 60, height: 40 })).toBe(false);
    expect(isSignatureTooLong([[{ x: 0.5, y: 0.5 }]], { width: 1920, height: 40_000 })).toBe(false);
  });
});

describe('PNG header checks (no decoding)', () => {
  test('reads the size from the first bytes of a PNG, also straight from base64', () => {
    const png = solidPng(123, 45);

    expect(readPngSize(png)).toEqual({ width: 123, height: 45 });
    expect(readPngSizeFromBase64(png.toString('base64'))).toEqual({ width: 123, height: 45 });
    expect(readPngSize(pngHeaderOnly(4000, 40_000))).toEqual({ width: 4000, height: 40_000 });
  });

  test('anything that does not start like a PNG is not a PNG', () => {
    const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(40)]);
    const noIhdr = Buffer.from(solidPng());
    noIhdr.write('IDAT', 12, 'ascii');

    expect(readPngSize(jpeg)).toBeNull();
    expect(readPngSize(solidPng().subarray(0, 20))).toBeNull();
    expect(readPngSize(noIhdr)).toBeNull();
    expect(readPngSizeFromBase64(Buffer.from('not a png at all, just text').toString('base64'))).toBeNull();
    expect(readPngSizeFromBase64('')).toBeNull();
  });

  test('size limits: width, height and total pixels', () => {
    expect(isAcceptableCaptureSize({ width: 1920, height: 10_000 })).toBe(true);
    expect(isAcceptableCaptureSize({ width: 4000, height: 15_000 })).toBe(true);
    expect(isAcceptableCaptureSize({ width: 4001, height: 100 })).toBe(false);
    expect(isAcceptableCaptureSize({ width: 100, height: 40_001 })).toBe(false);
    expect(isAcceptableCaptureSize({ width: 4000, height: 15_001 })).toBe(false);
    expect(isAcceptableCaptureSize({ width: 0, height: 10 })).toBe(false);
  });

  test('a truncated file does not end like a PNG', () => {
    const png = solidPng();
    expect(endsLikePng(png)).toBe(true);
    expect(endsLikePng(png.subarray(0, png.length - 5))).toBe(false);
    expect(endsLikePng(pngHeaderOnly(10, 10).subarray(0, 24))).toBe(false);
  });
});

describe('welfare capture store', () => {
  const SIZE = { width: 60, height: 40 };
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'deeri-store-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  test('stores a PNG under team/user/month and reports its size', () => {
    const store = createCaptureStore(dir);

    const stored = store.write('team-1', 'user-1', '2026-05', solidPng(30, 20), { width: 30, height: 20 });

    expect(stored).toEqual({ filePath: 'team-1/user-1/2026-05.png', width: 30, height: 20 });
    expect(store.read(stored.filePath)?.equals(solidPng(30, 20))).toBe(true);
    expect(store.read('team-1/user-1/2026-04.png')).toBeNull();
  });

  test('refuses ids, months and paths that could leave the capture folder', () => {
    const store = createCaptureStore(dir);
    const png = solidPng();

    expect(() => store.write('..', 'user-1', '2026-05', png, SIZE)).toThrow(/Unsafe/);
    expect(() => store.write('team-1', 'a/b', '2026-05', png, SIZE)).toThrow(/Unsafe/);
    expect(() => store.write('team-1', 'user-1', '../2026-05', png, SIZE)).toThrow(/Unsafe/);
    expect(() => store.read('../outside.png')).toThrow(/escapes/);
    expect(() => store.replace('../../outside.png', png)).toThrow(/escapes/);
    expect(() => store.removeTeam('../x')).toThrow(/Unsafe/);
  });

  test('replace swaps the content; removing a user or a team removes their files', () => {
    const store = createCaptureStore(dir);
    const a = store.write('team-1', 'user-1', '2026-05', solidPng(), SIZE);
    const b = store.write('team-1', 'user-2', '2026-05', solidPng(), SIZE);
    const c = store.write('team-2', 'user-3', '2026-05', solidPng(), SIZE);

    store.replace(a.filePath, solidPng(10, 10));
    expect(store.read(a.filePath)?.equals(solidPng(10, 10))).toBe(true);

    store.removeUser('team-1', 'user-1');
    expect(store.read(a.filePath)).toBeNull();
    expect(store.read(b.filePath)).not.toBeNull();

    store.removeTeam('team-1');
    expect(store.read(b.filePath)).toBeNull();
    expect(store.read(c.filePath)).not.toBeNull();

    store.remove(c.filePath);
    expect(store.read(c.filePath)).toBeNull();
  });
});

describe('welfare ledger workbook', () => {
  const ROW = { name: '홍길동', cardNumber: '9420123456785678', cardSuffix: '5678', credit: 300_000, prevBalance: 50_000, used: 120_500 };
  const INPUT = { month: '2026-05', department: '보안연구소', teamName: '픽셀팀', managerName: '김담당', rows: [ROW] };
  const sheetOf = async (input: Parameters<typeof buildLedger>[0]) => {
    const workbook = await readWorkbook(await buildLedger(input));
    const sheet = workbook.getWorksheet(ledgerSheetName(input.month));
    if (!sheet) throw new Error('sheet missing');
    return { workbook, sheet };
  };

  test('names: sheet, card cell and a Windows-safe file name without a zero-padded month', () => {
    expect(ledgerSheetName('2026-05')).toBe('2026년 5월');
    expect(maskedCard('1234')).toBe('****-****-****-1234');
    expect(ledgerCard({ cardNumber: '1234567890123456', cardSuffix: '3456' })).toBe('1234-5678-9012-3456');
    expect(ledgerCard({ cardNumber: null, cardSuffix: '3456' })).toBe('****-****-****-3456');
    expect(ledgerFileName('2026-01', '기술연구소', '보안팀')).toBe('2026년_1월_기술연구소_보안팀_복리후생비.xlsx');
    expect(ledgerFileName('2026-12', '기술연구소', '보안팀')).toBe('2026년_12월_기술연구소_보안팀_복리후생비.xlsx');
    // 부서명이 비어 있으면 그 마디를 뺀다.
    expect(ledgerFileName('2026-01', '', '보안팀')).toBe('2026년_1월_보안팀_복리후생비.xlsx');
    expect(ledgerFileName('2026-01', '  ', '보안팀')).toBe('2026년_1월_보안팀_복리후생비.xlsx');
    expect(ledgerFileName('2026-01', '...', '보안팀')).toBe('2026년_1월_보안팀_복리후생비.xlsx');
    expect(ledgerFileName('2026-11', 'R&D/1본부. ', 'A/B:C*?"<>|팀. ')).toBe(
      '2026년_11월_R&D_1본부_A_B_C______팀_복리후생비.xlsx',
    );
    expect(ledgerFileName('2026-11', '기술연구소', '...')).toBe('2026년_11월_기술연구소_팀_복리후생비.xlsx');
  });

  test('display width counts Korean characters as two columns', () => {
    expect(displayWidth('abc-123')).toBe(7);
    expect(displayWidth('보안연구소')).toBe(10);
    expect(displayWidth('R&D 본부')).toBe(8);
    expect(displayWidth('')).toBe(0);
  });

  test('the heading block: title, the internal-use line merged over B3:E3, and the manager', async () => {
    const { sheet } = await sheetOf(INPUT);

    expect(sheet.getCell('B2').value).toBe('부서별 복리후생비 관리대장');
    expect(sheet.getCell('B2').font).toMatchObject({ bold: true, size: 15, name: '맑은 고딕' });
    expect(sheet.getCell('B3').value).toBe('** 복리후생비 내역관리(내부 복리후생비 관리용)');
    expect(sheet.getCell('B3').font).toMatchObject({ bold: true, size: 10, name: '맑은 고딕' });
    expect(sheet.getCell('E3').isMerged).toBe(true);
    expect(sheet.getCell('E3').master.address).toBe('B3');
    expect(sheet.getCell('F3').isMerged).toBe(false);
    expect([sheet.getCell('B5').value, sheet.getCell('C5').value]).toEqual(['담당자', '김담당']);
  });

  test('a member row: full card number as text, department, team, real name and the amounts', async () => {
    const { sheet } = await sheetOf(INPUT);

    expect(['B', 'C', 'D', 'E', 'F', 'G', 'H', 'J'].map((c) => sheet.getCell(`${c}8`).value)).toEqual([
      '5월', '9420-1234-5678-5678', '보안연구소', '픽셀팀', '홍길동', 300_000, 50_000, 120_500,
    ]);
    expect(typeof sheet.getCell('C8').value).toBe('string');
    expect(sheet.getCell('C8').numFmt ?? 'General').not.toBe('#,##0');
    expect(sheet.getCell('I8').value).toEqual({ formula: 'G8+H8', result: 350_000 });
    expect(sheet.getCell('K8').value).toEqual({ formula: 'I8-J8', result: 229_500 });
    expect(sheet.getCell('B9').value).toBe('합계');
  });

  test('a negative previous balance is written as a negative number and carried into the sums', async () => {
    const overspent = { ...ROW, prevBalance: -12_300 };
    const { sheet } = await sheetOf({ ...INPUT, rows: [overspent, ROW] });

    expect(sheet.getCell('H8').value).toBe(-12_300);
    expect(sheet.getCell('H8').numFmt).toBe('#,##0');
    expect(sheet.getCell('I8').value).toEqual({ formula: 'G8+H8', result: 287_700 });
    expect(sheet.getCell('K8').value).toEqual({ formula: 'I8-J8', result: 167_200 });
    expect(JSON.stringify(sheet.getCell('H10').value)).toContain('37700');
  });

  test('an account without a stored full number falls back to the masked suffix', async () => {
    const { sheet } = await sheetOf({ ...INPUT, rows: [{ ...ROW, cardNumber: null }] });

    expect(sheet.getCell('C8').value).toBe('****-****-****-5678');
  });

  test('rows are tall enough for the font and every written cell is vertically centred', async () => {
    const { sheet } = await sheetOf({ ...INPUT, rows: [ROW, { ...ROW, name: '김철수' }] });

    expect(sheet.getRow(2).height).toBeGreaterThanOrEqual(26);
    for (const row of [3, 5, 7, 8, 9, 10]) expect([row, sheet.getRow(row).height]).toEqual([row, 18]);
    expect(sheet.properties.defaultRowHeight).toBe(18);
    const written: string[] = [];
    sheet.eachRow((row) =>
      row.eachCell((cell) => {
        if (cell.value !== null && cell.value !== '') written.push(`${cell.address}:${cell.alignment?.vertical}`);
      }),
    );
    expect(written.length).toBeGreaterThan(30);
    expect(written.filter((entry) => !entry.endsWith(':middle'))).toEqual([]);
  });

  test('every column has an explicit width that fits its content', async () => {
    const long = { ...INPUT, department: '가'.repeat(30), teamName: 'Platform Engineering Group 2', rows: [{ ...ROW, name: 'Alexandria Montgomery' }] };
    const { sheet } = await sheetOf(long);
    const widthOf = (column: string) => sheet.getColumn(column).width ?? 0;

    for (const column of ['B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L']) {
      expect([column, widthOf(column) > 0]).toEqual([column, true]);
    }
    expect(widthOf('C')).toBeGreaterThanOrEqual(displayWidth('1234-5678-9012-3456') + 2);
    expect(widthOf('I')).toBeGreaterThanOrEqual(displayWidth('사용가능금액') + 2);
    expect(widthOf('D')).toBeGreaterThanOrEqual(62);
    expect(widthOf('E')).toBeGreaterThanOrEqual(displayWidth(long.teamName) + 2);
    expect(widthOf('F')).toBeGreaterThanOrEqual(displayWidth('Alexandria Montgomery') + 2);
    // 짧은 내용이면 정해 둔 최소 너비다.
    const short = await sheetOf(INPUT);
    expect([short.sheet.getColumn('D').width, short.sheet.getColumn('F').width]).toEqual([16, 12]);
  });

  test('an empty team still produces a sheet with a zero total row', async () => {
    const { workbook, sheet } = await sheetOf({ ...INPUT, rows: [] });

    expect(workbook.worksheets).toHaveLength(1);
    expect(sheet.getCell('B8').value).toBe('합계');
    expect(sheet.getCell('G8').value).toBe(0);
  });
});
