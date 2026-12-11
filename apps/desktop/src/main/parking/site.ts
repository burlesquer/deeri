import type { Browser, Page } from 'puppeteer-core';
import { IPARKING_HOME_URL } from '../../common/parking';
import { logError } from '../log';
import { findMailplugBrowser, launchHeadless, openLoginWindow, profileDir, removeProfile } from '../mailplug/browser';
import { siteFailed, siteOk, type SiteResult } from '../mailplug/site-types';
import { APPLY_UNSURE_MESSAGE, applyCoupon, CANCEL_UNSURE_MESSAGE, cancelCoupon, openHome, readStatus, searchCars } from './site-pages';
import { BROWSER_BUSY_MESSAGE, BROWSER_MISSING_MESSAGE, SITE_ERROR_MESSAGE, type ParkingSite } from './site-types';

const SCOPE = 'parking-site';
/** 마지막 일이 끝나고 이만큼 조용하면 브라우저를 닫는다. 그 안에 또 부르면 띄우는 시간을 아낀다. */
const IDLE_CLOSE_MS = 90_000;

export interface ParkingSiteOptions {
  /** 프로필 폴더들을 두는 곳 (userData 아래) */
  profileRoot: string;
  findBrowser?: () => string | null;
}

interface Session {
  userId: string;
  browser: Browser;
  page: Page;
}

/**
 * 브라우저 하나를 잠깐 살려 두고 일을 한 줄로 세운다. (메일플러그의 site.ts와 같은 방식)
 * 프로필은 한 프로세스만 쓸 수 있으므로, 로그인 창을 열기 전에는 먼저 닫는다. 일마다 홈 화면부터 새로 연다.
 */
export function createParkingSite({ profileRoot, findBrowser = findMailplugBrowser }: ParkingSiteOptions): ParkingSite {
  let session: Session | null = null;
  let idleTimer: NodeJS.Timeout | null = null;
  let queue: Promise<unknown> = Promise.resolve();

  const closeSession = async (): Promise<void> => {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = null;
    const current = session;
    session = null;
    if (!current) return;
    await current.browser.close().catch((error: unknown) => logError(SCOPE, error instanceof Error ? error.name : 'close failed'));
  };

  /** 일을 한 줄로 세운다. 앞의 일이 실패해도 다음 일은 한다. */
  const enqueue = <T>(job: () => Promise<T>): Promise<T> => {
    const run = queue.then(job, job);
    queue = run.catch(() => undefined);
    return run;
  };

  const armIdle = (): void => {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(() => void enqueue(closeSession), IDLE_CLOSE_MS);
    idleTimer.unref();
  };

  const open = async (userId: string): Promise<Session | string> => {
    if (session && session.userId === userId && session.browser.connected) return session;
    await closeSession();
    const executable = findBrowser();
    if (!executable) return BROWSER_MISSING_MESSAGE;
    const browser = await launchHeadless(executable, profileDir(profileRoot, userId));
    if (!browser) return BROWSER_BUSY_MESSAGE;
    try {
      session = { userId, browser, page: (await browser.pages())[0] ?? (await browser.newPage()) };
      return session;
    } catch (error) {
      // 띄운 브라우저를 남겨 두면 프로필이 잠긴 채라 다음 일도 못 한다.
      await browser.close().catch(() => undefined);
      throw error;
    }
  };

  /**
   * 홈 화면을 열어 일을 하고, 로그인이 풀렸거나 뜻밖의 오류가 나면 브라우저를 닫는다.
   * crashed는 일하다 뜻밖의 오류가 났을 때 돌려줄 결과를 만든다.
   */
  const work = <T>(
    userId: string,
    job: (page: Page) => Promise<SiteResult<T>>,
    crashed: () => SiteResult<T> = () => siteFailed(SITE_ERROR_MESSAGE),
  ): Promise<SiteResult<T>> =>
    enqueue(async () => {
      try {
        const current = await open(userId);
        if (typeof current === 'string') return siteFailed(current);
        const home = await openHome(current.page);
        const result = home.kind === 'ok' ? await job(current.page) : home;
        if (result.kind === 'logged-out') await closeSession();
        else armIdle();
        return result;
      } catch (error) {
        // 화면의 글자가 섞일 수 있으므로 오류의 이름만 남긴다.
        logError(SCOPE, error instanceof Error ? error.name : 'error');
        await closeSession();
        return crashed();
      }
    });

  return {
    status: (userId) => work(userId, readStatus),
    cars: (userId, tail) =>
      work(userId, async (page) => {
        const found = await searchCars(page, tail);
        return found.kind === 'ok' ? siteOk(found.data.cars) : found;
      }),
    apply: (userId, job) => {
      let confirmed = false;
      return work(
        userId,
        (page) => applyCoupon(page, job, () => (confirmed = true)),
        // 확인을 누른 뒤에 난 오류면 적용됐을 수도 있다고 알린다. 그 전이면 적용되지 않은 것이 확실하다.
        () => (confirmed ? siteOk({ applied: false, unsure: true, message: APPLY_UNSURE_MESSAGE }) : siteFailed(SITE_ERROR_MESSAGE)),
      );
    },
    cancel: (userId, job) => {
      let confirmed = false;
      return work(
        userId,
        (page) => cancelCoupon(page, job, () => (confirmed = true)),
        () => (confirmed ? siteOk({ applied: false, unsure: true, message: CANCEL_UNSURE_MESSAGE }) : siteFailed(SITE_ERROR_MESSAGE)),
      );
    },
    openLogin: (userId) =>
      enqueue(async () => {
        await closeSession();
        const executable = findBrowser();
        return executable ? openLoginWindow(executable, profileDir(profileRoot, userId), IPARKING_HOME_URL) : null;
      }),
    forget: (userId) =>
      enqueue(async () => {
        await closeSession();
        return removeProfile(profileDir(profileRoot, userId));
      }),
    close: () => enqueue(closeSession),
  };
}
