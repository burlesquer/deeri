import { collectedItemSchema } from '@deeri/shared';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { browserCandidates, findBrowser } from '../src/browser.js';
import { createCollectorWithInternals, type Collector } from '../src/collector.js';
import type { WooricardTestOverrides } from '../src/drivers/wooricard/index.js';
import { createProfileDir, PROFILE_PREFIX } from '../src/drivers/wooricard/profileDir.js';
import { openSession } from '../src/drivers/wooricard/session.js';
import { startMockSite, type MockSite } from './helpers/mockSite.js';

/**
 * 이 PC에 설치된 Chrome으로 로컬 모의 사이트(test/helpers/mockSite.ts)를 상대로 돌려 보는 테스트.
 * 우리카드 실제 사이트에는 접속하지 않는다. 브라우저가 없으면 통째로 건너뛴다.
 */

const browser = findBrowser();
const installedBrowsers = browserCandidates(process.env, process.platform).filter((candidate) => existsSync(candidate));

/** 대기들을 1/10로 줄인다(고정 대기와 시간 한도 모두). 순서와 횟수는 그대로다. */
const TIME_SCALE = 10;
const fastSleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms / TIME_SCALE));
const fastNow = (): number => Date.now() * TIME_SCALE;

// 따옴표·역슬래시·태그가 섞인 아이디, 대소문자·숫자·쉬프트 기호·일반 기호가 섞인 비밀번호
const LOGIN_ID = `ho'ng"\\gil</script>`;
const PASSWORD = 'aB3!x-Z9@q.KK7';
const credentials = { loginId: LOGIN_ID, password: PASSWORD, cardSuffix: '7890' };
const novemberRequest = { credentials, month: '2026-11', today: '2026-12-09', knownApprovalNos: [] as string[] };
const NOW = new Date('2026-12-09T03:00:00Z');

describe.skipIf(browser === null)('wooricard collector against the mock site', () => {
  let site: MockSite;
  let root: string;
  let notes: string[];
  const collectors: Collector[] = [];

  const makeCollector = (overrides: WooricardTestOverrides = {}, jobTimeoutMs?: number): Collector => {
    const collector = createCollectorWithInternals(
      {
        userDataRoot: root,
        onNote: (note) => notes.push(note),
        ...(jobTimeoutMs === undefined ? {} : { jobTimeoutMs }),
      },
      {
        clock: () => NOW,
        wooricard: {
          loginUrl: site.loginUrl,
          historyUrl: site.historyUrl,
          allowedOrigin: site.origin,
          sleep: fastSleep,
          now: fastNow,
          ...overrides,
        },
      },
    );
    collectors.push(collector);
    return collector;
  };

  beforeEach(async () => {
    site = await startMockSite({ loginId: LOGIN_ID, password: PASSWORD });
    root = await mkdtemp(path.join(os.tmpdir(), 'wc-browser-test-'));
    notes = [];
  });

  afterEach(async () => {
    await Promise.all(collectors.splice(0).map((collector) => collector.dispose()));
    await site.close();
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });

  it('verifies: one login through the keypad, the exact card, this month, logout, profile removed', async () => {
    // 지난 실행이 남긴 프로필(은행 세션이 들어 있을 수 있다)
    const stale = await createProfileDir(root);
    await mkdir(path.join(stale, 'Default'));
    await writeFile(path.join(stale, 'Default', 'Cookies'), 'old session');

    expect(await makeCollector().verify(credentials)).toEqual({ ok: true });

    expect(site.authAttempts).toEqual([{ id: LOGIN_ID, pw: PASSWORD }]);
    expect(site.securityPageHits).toBe(0);
    expect(site.historyQueries.length).toBeGreaterThanOrEqual(1);
    for (const query of site.historyQueries) {
      expect(query).toMatchObject({ card: 'C2', from: '2026.12.01', to: '2026.12.09' });
    }
    expect(site.logouts).toBe(1);
    // 남는 프로필 폴더가 없다: 이번 것도, 예전 것도.
    expect(await readdir(root)).toEqual([]);
    expect(notes).toContain('profile:swept 1');
    expect(notes).toContain('profile:removed');
    for (const secret of Object.values(credentials)) expect(notes.join('\n')).not.toContain(secret);
  });

  it('reports LOGIN_FAILED after exactly one attempt when the password is wrong', async () => {
    const result = await makeCollector().verify({ ...credentials, password: 'aB3!x-Z9@q.KK8' });
    expect(result).toMatchObject({ ok: false, reason: 'LOGIN_FAILED' });
    expect(site.authAttempts).toHaveLength(1);
    expect(site.historyQueries).toHaveLength(0);
    expect(notes.filter((note) => note === 'login:start')).toHaveLength(1);
    expect(await readdir(root)).toEqual([]);
  });

  it('reports CARD_NOT_FOUND for digits that only appear mid-number, without querying', async () => {
    // '5412'는 모든 카드번호의 앞자리다.
    const result = await makeCollector().verify({ ...credentials, cardSuffix: '5412' });
    expect(result).toMatchObject({ ok: false, reason: 'CARD_NOT_FOUND' });
    expect(site.historyQueries).toHaveLength(0);
  });

  it('refuses to query when the page does not confirm the selected card', async () => {
    const result = await makeCollector({ historyUrl: `${site.historyUrl}?stalecard=1` }).verify(credentials);
    expect(result).toMatchObject({ ok: false, reason: 'SITE_ERROR' });
    expect(site.historyQueries).toHaveLength(0);
  });

  it('collects a past month: expands past 50 rows, parses, enriches only unknown approvals', async () => {
    const result = await makeCollector().collect({ ...novemberRequest, knownApprovalNos: ['30000003', '30000004'] });
    if (!result.ok) throw new Error(`expected ok, got ${result.reason}: ${result.detail}`);

    // 60줄 + 지난달 1줄 가운데: 지난달 줄과 전액 취소 줄이 빠진다.
    expect(result.items).toHaveLength(59);
    for (const item of result.items) expect(collectedItemSchema.safeParse(item).success).toBe(true);
    const byNo = new Map(result.items.map((item) => [item.approvalNo, item]));
    expect(byNo.get('30000000')).toEqual({
      approvalNo: '30000000',
      date: '2026-11-01',
      merchant: '가맹점0',
      amount: 1000,
      category: '일반한식',
    });
    expect(byNo.has('30000001')).toBe(false);
    expect(byNo.get('30000002')?.amount).toBe(520);
    expect(byNo.get('30000003')?.category).toBeNull();
    expect(byNo.get('30000005')?.category).toBeNull();
    expect(byNo.get('30000059')?.category).toBe('일반한식');
    expect(byNo.has('39999999')).toBe(false);
    expect(result.items.every((item) => item.merchant !== 'OTHER PERSON')).toBe(true);

    for (const query of site.historyQueries) {
      expect(query).toMatchObject({ card: 'C2', from: '2026.11.01', to: '2026.11.30' });
    }
    expect(site.historyQueries.at(-1)?.max).toBe('100');
    expect(site.merchantLookups).toHaveLength(57);
    expect(site.merchantLookups).not.toContain('30000003');
    expect(site.merchantLookups).not.toContain('30000004');
    expect(site.authAttempts).toHaveLength(1);
  }, 60_000);

  it('collects several months with a single login, keeping their rows apart', async () => {
    const months = ['2026-11', '2026-10', '2026-12'].map((month) => ({ month, knownApprovalNos: [] }));
    const seen: [string, number][] = [];
    const result = await makeCollector().collectMonths({ credentials, months, today: '2026-12-09' }, async (month, items) => {
      expect(items.every((item) => item.date.startsWith(month))).toBe(true);
      seen.push([month, items.length]);
      return true;
    });

    expect(result).toEqual({ ok: true });
    // 10월은 내역이 없는 달이다.
    expect(seen).toEqual([['2026-11', 59], ['2026-10', 0], ['2026-12', 2]]);
    expect(site.historyQueries.every((query) => query.card === 'C2')).toBe(true);
    expect(site.authAttempts).toHaveLength(1);
    expect(site.logouts).toBe(1);
    expect(await readdir(root)).toEqual([]);
  }, 60_000);

  it('captures the history page as PNG bytes', async () => {
    const result = await makeCollector().capture(novemberRequest);
    if (!result.ok) throw new Error(`expected ok, got ${result.reason}: ${result.detail}`);
    expect(result.png).toBeInstanceOf(Uint8Array);
    expect(Buffer.from(result.png.subarray(1, 4)).toString('latin1')).toBe('PNG');
    expect(result.png.length).toBeGreaterThan(1000);
    expect(site.historyQueries[0]).toMatchObject({ card: 'C2', from: '2026.11.01' });
  }, 60_000);

  it('reports SITE_ERROR when the history page bounces back to login', async () => {
    const result = await makeCollector({ historyUrl: `${site.historyUrl}?expired=1` }).verify(credentials);
    expect(result).toMatchObject({ ok: false, reason: 'SITE_ERROR' });
    expect(site.historyQueries).toHaveLength(0);
    expect(site.authAttempts).toHaveLength(1);
  });

  it('reports SITE_ERROR when the grid is missing', async () => {
    const result = await makeCollector({ historyUrl: `${site.historyUrl}?nogrid=1` }).verify(credentials);
    expect(result).toMatchObject({ ok: false, reason: 'SITE_ERROR' });
    if (result.ok) throw new Error('expected failure');
    expect(result.detail).toContain('grid');
  }, 60_000);

  it('types no credentials when the page is not on the pinned origin', async () => {
    // 허용 출처를 바꾸지 않으면(= 운영 기본값 https://pc.wooricard.com) 모의 사이트는 남의 사이트다.
    const collector = createCollectorWithInternals(
      { userDataRoot: root },
      { wooricard: { loginUrl: site.loginUrl, historyUrl: site.historyUrl, sleep: fastSleep, now: fastNow } },
    );
    collectors.push(collector);
    const result = await collector.verify(credentials);
    expect(result).toMatchObject({ ok: false, reason: 'SITE_ERROR' });
    expect(site.authAttempts).toHaveLength(0);
    expect(await readdir(root)).toEqual([]);
  });

  it('kills the browser, removes the profile and reports SITE_ERROR on timeout', async () => {
    const startedAt = Date.now();
    const result = await makeCollector({}, 1000).collect(novemberRequest);
    expect(result).toMatchObject({ ok: false, reason: 'SITE_ERROR' });
    expect(Date.now() - startedAt).toBeLessThan(15_000);
    expect(JSON.stringify(result)).not.toContain(PASSWORD);
    // 정리(프로필 삭제)는 작업이 완전히 끝난 뒤에 확인한다.
    await collectors[0]?.dispose();
    const leftovers = (await readdir(root)).filter((name) => name.startsWith(PROFILE_PREFIX));
    expect(leftovers).toEqual([]);
  });

  it('dispose stops a running job', async () => {
    const collector = makeCollector();
    const pending = collector.collect(novemberRequest);
    await new Promise((resolve) => setTimeout(resolve, 800));
    expect(collector.busy).toBe(true);
    await collector.dispose();
    expect(await pending).toMatchObject({ ok: false, reason: 'SITE_ERROR' });
    expect(collector.busy).toBe(false);
  });
});

describe.skipIf(installedBrowsers.length === 0)('browser session setup', () => {
  it.each(installedBrowsers)('works with %s', async (executablePath) => {
    const site = await startMockSite({ loginId: 'x', password: 'y' });
    const root = await mkdtemp(path.join(os.tmpdir(), 'wc-session-test-'));
    const session = await openSession({
      executablePath,
      userDataDir: await createProfileDir(root),
      sleep: fastSleep,
      now: fastNow,
      disablePopupKiller: true,
    });
    try {
      await session.navigateTo(site.loginUrl);
      expect(await session.evaluate('window.vp_checkVp20Install() && window.vp_isUse()')).toBe(true);
      expect(await session.evaluate(`document.cookie.includes('IPinside6.isInstalled=YES')`)).toBe(true);
      expect(await session.evaluate('window.__popupKillerActive')).toBe(true);
      expect(await session.evaluate('navigator.userAgent')).toContain('Chrome/145.0.0.0');
      expect(await session.evaluate('[window.innerWidth, window.innerHeight]')).toEqual([1920, 1080]);

      const hostile = `'); document.title = 'pwned'; ('\n</script>\\`;
      expect(await session.call('function(a, b) { return [a, b.n]; }', hostile, { n: 7 })).toEqual([hostile, 7]);
      await session.typeTextInField('#userId', hostile);
      expect(await session.evaluate(`document.querySelector('#userId').value`)).toBe(hostile.replace('\n', ''));
      expect(await session.evaluate('document.title')).not.toBe('pwned');

      await session.evaluate(`location.href = '/H1MMB205.do'; true`);
      await session.sleep(3000);
      expect(site.securityPageHits).toBe(0);
      expect(await session.evaluate('location.pathname')).toBe('/H2BMM201S01.do');

      expect(await session.waitForExpr('false', { timeout: 200, interval: 50 })).toBe(false);
      expect(await session.waitForExpr(`!!document.querySelector('#doLogin')`, { timeout: 2000 })).toBe(true);
      await expect(session.clickSelector('#nope')).rejects.toThrow('Not found');
      expect((await session.fullPageScreenshot()).length).toBeGreaterThan(100);
    } finally {
      await session.close();
      await session.close();
      await site.close();
      await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    }
  });
});
