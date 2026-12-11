import type { Browser, Page } from 'puppeteer-core';
import { logError } from '../log';
import { findMailplugBrowser, launchHeadless, openLoginWindow, profileDir, removeProfile } from './browser';
import { textOf } from './dom';
import { applyLeave } from './site-apply';
import { arrive, attendanceReady, readCore, readDocs, readMonth, SLOW_MESSAGE } from './site-read';
import {
  BROWSER_BUSY_MESSAGE,
  BROWSER_MISSING_MESSAGE,
  LOGGED_OUT,
  SITE_ERROR_MESSAGE,
  siteFailed,
  type MailplugSite,
  type SiteResult,
} from './site-types';
import { withdrawLeave } from './site-withdraw';
import { MAILPLUG_ATTENDANCE_URL } from '../../common/mailplug';

const SCOPE = 'mailplug-site';
/** 마지막 일이 끝나고 이만큼 조용하면 브라우저를 닫는다. 그 안에 또 부르면 띄우는 시간을 아낀다. */
const IDLE_CLOSE_MS = 150_000;

export interface MailplugSiteOptions {
  /** 프로필 폴더들을 두는 곳 (userData 아래) */
  profileRoot: string;
  findBrowser?: () => string | null;
}

interface Session {
  userId: string;
  browser: Browser;
  /** 근태 화면을 띄워 두는 탭 */
  attendance: Page;
  /** 근태 화면이 지금 떠 있는지 */
  attendanceShown: boolean;
  /** 내 신청 문서를 여는 탭 */
  documents: Page | null;
}

/**
 * 브라우저 하나를 잠깐 살려 두고 일을 한 줄로 세운다.
 * 프로필은 한 프로세스만 쓸 수 있으므로, 다른 사람의 일이나 로그인 창을 열기 전에는 먼저 닫는다.
 */
export function createMailplugSite({ profileRoot, findBrowser = findMailplugBrowser }: MailplugSiteOptions): MailplugSite {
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
      const attendance = (await browser.pages())[0] ?? (await browser.newPage());
      session = { userId, browser, attendance, attendanceShown: false, documents: null };
      return session;
    } catch (error) {
      // 띄운 브라우저를 남겨 두면 프로필이 잠긴 채라 다음 일도 못 한다.
      await browser.close().catch(() => undefined);
      throw error;
    }
  };

  /** 세션을 열어 일을 하고, 로그인이 풀렸거나 뜻밖의 오류가 나면 브라우저를 닫는다. */
  const work = <T>(userId: string, job: (current: Session) => Promise<SiteResult<T>>): Promise<SiteResult<T>> =>
    enqueue(async () => {
      try {
        const current = await open(userId);
        if (typeof current === 'string') return siteFailed(current);
        const result = await job(current);
        if (result.kind === 'logged-out') await closeSession();
        else armIdle();
        return result;
      } catch (error) {
        // 화면의 글자가 섞일 수 있으므로 오류의 이름만 남긴다.
        logError(SCOPE, error instanceof Error ? error.name : 'error');
        await closeSession();
        return siteFailed(SITE_ERROR_MESSAGE);
      }
    });

  const documentsPage = async (current: Session): Promise<Page> => {
    if (current.documents && !current.documents.isClosed()) return current.documents;
    const page = await current.browser.newPage();
    session = { ...current, documents: page };
    return page;
  };

  const showAttendance = async (current: Session): Promise<SiteResult<null>> => {
    const arrival = await arrive(current.attendance, MAILPLUG_ATTENDANCE_URL, () => attendanceReady(current.attendance));
    if (session?.browser === current.browser) session = { ...session, attendanceShown: arrival === 'app' };
    if (arrival === 'login') return LOGGED_OUT;
    return arrival === 'app' ? { kind: 'ok', data: null } : siteFailed(SLOW_MESSAGE);
  };

  return {
    core: (userId) =>
      work(userId, async (current) => {
        const result = await readCore(current.attendance);
        if (session?.browser === current.browser) session = { ...session, attendanceShown: result.kind === 'ok' };
        return result;
      }),
    month: (userId, month, me) =>
      work(userId, async (current) => {
        // 근태 화면이 없거나 이미 그 달을 보고 있으면(넘길 것이 없다) 새로 띄워 이번 달부터 넘긴다.
        const onTarget = current.attendanceShown && (await textOf(current.attendance, '#titleMonth')) === month;
        if (!current.attendanceShown || onTarget) {
          const shown = await showAttendance(current);
          if (shown.kind !== 'ok') return shown;
        }
        return readMonth(current.attendance, month, me);
      }),
    docs: (userId) => work(userId, async (current) => readDocs(await documentsPage(current))),
    apply: (userId, input, form) =>
      work(userId, async (current) => {
        // 열려 있던 창이나 넘겨 둔 달이 남지 않게 근태 화면을 새로 띄운다.
        const shown = await showAttendance(current);
        if (shown.kind !== 'ok') return shown;
        const result = await applyLeave(current.attendance, input, form);
        if (session?.browser === current.browser) session = { ...session, attendanceShown: false };
        return result;
      }),
    withdraw: (userId, doc) => work(userId, async (current) => withdrawLeave(await documentsPage(current), doc)),
    openLogin: (userId) =>
      enqueue(async () => {
        await closeSession();
        const executable = findBrowser();
        return executable ? openLoginWindow(executable, profileDir(profileRoot, userId)) : null;
      }),
    forget: (userId) =>
      enqueue(async () => {
        await closeSession();
        return removeProfile(profileDir(profileRoot, userId));
      }),
    close: () => enqueue(closeSession),
  };
}
