import { collectedItemSchema } from '@deeri/shared';
import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { createFakeDriver } from '../src/drivers/fake.js';
import { encodeSolidPng } from '../src/drivers/png.js';

const signal = new AbortController().signal;
const credentials = { loginId: 'tester', password: 'correct', cardSuffix: '1234' };
const collectRequest = { credentials, month: '2026-11', today: '2026-12-09', knownApprovalNos: [] };

describe('fake driver', () => {
  const driver = createFakeDriver();

  it('verifies ordinary credentials', async () => {
    const result = await driver.verify(credentials, signal);
    expect(result).toEqual({ ok: true });
  });

  it('fails login for the password "wrong" on every job type', async () => {
    const bad = { ...credentials, password: 'wrong' };
    expect(await driver.verify(bad, signal)).toMatchObject({ ok: false, reason: 'LOGIN_FAILED' });
    expect(await driver.collect({ ...collectRequest, credentials: bad }, signal)).toMatchObject({
      ok: false,
      reason: 'LOGIN_FAILED',
    });
    expect(await driver.capture({ ...collectRequest, credentials: bad }, signal)).toMatchObject({
      ok: false,
      reason: 'LOGIN_FAILED',
    });
  });

  it('reports BROWSER_NOT_FOUND for the password "no-browser"', async () => {
    expect(await driver.verify({ ...credentials, password: 'no-browser' }, signal)).toMatchObject({
      ok: false,
      reason: 'BROWSER_NOT_FOUND',
    });
  });

  it('reports CARD_NOT_FOUND for the suffix 0000 and SITE_ERROR for the password "site-error"', async () => {
    expect(await driver.verify({ ...credentials, cardSuffix: '0000' }, signal)).toMatchObject({
      ok: false,
      reason: 'CARD_NOT_FOUND',
    });
    expect(await driver.verify({ ...credentials, password: 'site-error' }, signal)).toMatchObject({
      ok: false,
      reason: 'SITE_ERROR',
    });
  });

  it('returns the same items for the same month every time', async () => {
    const first = await driver.collect(collectRequest, signal);
    const second = await driver.collect(collectRequest, signal);
    expect(first).toEqual(second);
    const parsed = first;
    if (!parsed.ok) throw new Error('expected ok');
    for (const item of parsed.items) expect(collectedItemSchema.safeParse(item).success).toBe(true);
    expect(parsed.items.length).toBeGreaterThanOrEqual(3);
    expect(new Set(parsed.items.map((it) => it.approvalNo)).size).toBe(parsed.items.length);
    for (const item of parsed.items) expect(item.date.startsWith('2026-11-')).toBe(true);
  });

  it('returns different items for different months', async () => {
    const november = await driver.collect(collectRequest, signal);
    const october = await driver.collect({ ...collectRequest, month: '2026-10' }, signal);
    expect(november).not.toEqual(october);
  });

  it('never returns dates after today and nothing for a future month', async () => {
    const current = await driver.collect({ ...collectRequest, month: '2026-12', today: '2026-12-02' }, signal);
    if (!current.ok) throw new Error('expected ok');
    for (const item of current.items) expect(item.date <= '2026-12-02').toBe(true);
    const full = await driver.collect({ ...collectRequest, month: '2026-12', today: '2026-12-31' }, signal);
    if (!full.ok) throw new Error('expected ok');
    expect(full.items.length).toBeGreaterThanOrEqual(current.items.length);
    expect(full.items.slice(0, current.items.length)).toEqual(current.items);
    const future = await driver.collect({ ...collectRequest, month: '2027-01', today: '2026-12-09' }, signal);
    expect(future).toEqual({ ok: true, items: [] });
  });

  it('leaves the category empty for approval numbers the caller already knows', async () => {
    const fresh = await driver.collect(collectRequest, signal);
    if (!fresh.ok) throw new Error('expected ok');
    expect(fresh.items.every((it) => typeof it.category === 'string')).toBe(true);
    const known = fresh.items[0]?.approvalNo ?? '';
    const again = await driver.collect({ ...collectRequest, knownApprovalNos: [known] }, signal);
    if (!again.ok) throw new Error('expected ok');
    expect(again.items[0]?.category).toBeNull();
    expect(again.items[1]?.category).not.toBeNull();
  });

  it('captures a valid PNG', async () => {
    const result = await driver.capture(collectRequest, signal);
    if (!result.ok) throw new Error('expected ok');
    expect(result.png).toBeInstanceOf(Uint8Array);
    const png = Buffer.from(result.png);
    expect(png.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    expect(png.subarray(12, 16).toString('latin1')).toBe('IHDR');
    expect(png.subarray(png.length - 8, png.length - 4).toString('latin1')).toBe('IEND');
  });
});

describe('encodeSolidPng', () => {
  it('writes the size into IHDR and one filtered scanline per row', () => {
    const png = encodeSolidPng(3, 2, [10, 20, 30]);
    expect(png.readUInt32BE(16)).toBe(3);
    expect(png.readUInt32BE(20)).toBe(2);
    const idatLength = png.readUInt32BE(33);
    expect(png.subarray(37, 41).toString('latin1')).toBe('IDAT');
    const raw = inflateSync(png.subarray(41, 41 + idatLength));
    expect(raw.length).toBe(2 * (1 + 3 * 3));
    expect([...raw.subarray(0, 4)]).toEqual([0, 10, 20, 30]);
  });

  it('produces checksums a strict decoder accepts', () => {
    // IEND 청크의 CRC는 고정값이다.
    const png = encodeSolidPng(1, 1, [0, 0, 0]);
    expect(png.subarray(png.length - 4).toString('hex')).toBe('ae426082');
  });
});
