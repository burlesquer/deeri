import {
  collectedItemSchema,
  type CollectedItem,
  type CollectorCaptureRequest,
  type CollectorCaptureResult,
  type CollectorCollectMonthsRequest,
  type CollectorCollectRequest,
  type CollectorCollectResult,
  type CollectorCredentials,
  type CollectorFailure,
  type CollectorVerifyResult,
} from '@deeri/shared';
import { resolveBrowser } from '../../browser.js';
import type { Driver, MonthSink } from '../driver.js';
import { ALLOWED_ORIGIN, HISTORY_URL, LOGIN_URL } from './constants.js';
import { kstToday, resolveDateRange, type DateRange } from './dates.js';
import { BrowserNotFoundError, SiteError, toFailure } from './errors.js';
import { createHistoryFetcher, type HistoryFetcher } from './history.js';
import { createLoginFlow, type LoginFlow } from './login.js';
import { createProfileDir, removeProfileDir, sweepProfileDirs } from './profileDir.js';
import { parseGridRows } from './rows.js';
import { openSession, type Session, type Sleep } from './session.js';
import { createTransKey } from './transkey.js';

/** 로그아웃 뒤 브라우저를 닫기 전에 두는 대기 */
const AFTER_LOGOUT_DELAY_MS = 2_000;
/** 화면이 멈춰 로그아웃이 끝나지 않아도 브라우저는 닫아야 하므로 기다리는 시간에 한도를 둔다. */
const LOGOUT_LIMIT_MS = 8_000;
const MAX_MERCHANT_LENGTH = 200;
const MAX_CATEGORY_LENGTH = 100;

/**
 * 테스트에서만 바꾸는 값들. 공개 API(createCollector)로는 넘길 수 없다:
 * 접속 주소와 허용 출처는 운영에서 항상 우리카드로 고정이다.
 */
export interface WooricardTestOverrides {
  loginUrl?: string;
  historyUrl?: string;
  allowedOrigin?: string;
  /** 대기 시간을 줄일 때 둘을 같은 비율로 바꾼다. */
  sleep?: Sleep;
  now?: () => number;
}

export interface WooricardDriverOptions {
  /** 직접 지정한 브라우저. 없으면 이 PC에 설치된 Chrome을 찾는다. */
  browserPath?: string | undefined;
  /** 이 아래에 작업마다 새 프로필 폴더를 만들고, 끝나면 지운다. */
  userDataRoot: string;
  clock?: () => Date;
  /** 값은 받지 않는다. 일어난 일을 단계 이름으로만 알린다. */
  onNote?: (note: string) => void;
  testOverrides?: WooricardTestOverrides;
}

interface JobContext {
  session: Session;
  history: HistoryFetcher;
}

function secretsOf(credentials: CollectorCredentials): readonly string[] {
  return [credentials.loginId, credentials.password, credentials.cardSuffix];
}

function monthOf(date: string): string {
  return date.slice(0, 7);
}

export function createWooricardDriver(options: WooricardDriverOptions): Driver {
  const { userDataRoot, clock = () => new Date(), onNote = () => undefined, testOverrides = {} } = options;
  const loginUrl = testOverrides.loginUrl ?? LOGIN_URL;
  const historyUrl = testOverrides.historyUrl ?? HISTORY_URL;
  const allowedOrigin = testOverrides.allowedOrigin ?? ALLOWED_ORIGIN;

  async function logoutQuietly(session: Session, login: LoginFlow): Promise<void> {
    onNote('logout');
    await Promise.race([
      login.logout().then(() => session.sleep(AFTER_LOGOUT_DELAY_MS)),
      new Promise<void>((resolve) => setTimeout(resolve, LOGOUT_LIMIT_MS).unref()),
    ]).catch(() => undefined);
  }

  /** 브라우저를 띄워 로그인 → work → 로그아웃까지. 브라우저는 어떻게 끝나든 닫는다. */
  async function runInBrowser<T>(
    executablePath: string,
    userDataDir: string,
    credentials: CollectorCredentials,
    signal: AbortSignal,
    work: (context: JobContext) => Promise<T>,
  ): Promise<T> {
    onNote('browser:launch');
    const session = await openSession({
      executablePath,
      userDataDir,
      // 관찰자가 가맹점 상세 조회까지 방해하므로 항상 끈다(예전 프로그램과 같다).
      disablePopupKiller: true,
      ...(testOverrides.sleep ? { sleep: testOverrides.sleep } : {}),
      ...(testOverrides.now ? { now: testOverrides.now } : {}),
    });
    const onAbort = (): void => {
      void session.close();
    };
    signal.addEventListener('abort', onAbort, { once: true });
    const login = createLoginFlow(session, createTransKey(session), { loginUrl, allowedOrigin });
    try {
      signal.throwIfAborted();
      onNote('login:start');
      await login.login(credentials.loginId, credentials.password);
      onNote('login:ok');
      const history = createHistoryFetcher(session, login, { historyUrl, allowedOrigin });
      return await work({ session, history });
    } finally {
      signal.removeEventListener('abort', onAbort);
      if (!signal.aborted) await logoutQuietly(session, login);
      await session.close();
      onNote('browser:closed');
    }
  }

  /**
   * 작업 하나: 브라우저 찾기 → 새 프로필 폴더 → 로그인 → work → 로그아웃 → 브라우저 닫기 → 프로필 삭제.
   * 브라우저가 없으면 로그인을 시도하기 전에 BROWSER_NOT_FOUND로 끝난다.
   */
  async function withLoggedInSession<T>(
    credentials: CollectorCredentials,
    signal: AbortSignal,
    work: (context: JobContext) => Promise<T>,
  ): Promise<T> {
    signal.throwIfAborted();
    const executablePath = resolveBrowser(options.browserPath);
    if (executablePath === null) throw new BrowserNotFoundError();

    // 지난번에 비정상 종료했다면 은행 세션이 담긴 프로필이 남아 있을 수 있다. 먼저 지운다.
    const swept = await sweepProfileDirs(userDataRoot);
    if (swept > 0) onNote(`profile:swept ${swept}`);
    const userDataDir = await createProfileDir(userDataRoot);
    try {
      return await runInBrowser(executablePath, userDataDir, credentials, signal, work);
    } finally {
      const removed = await removeProfileDir(userDataDir);
      onNote(removed ? 'profile:removed' : 'profile:remove-failed');
    }
  }

  async function verify(credentials: CollectorCredentials, signal: AbortSignal): Promise<CollectorVerifyResult> {
    try {
      const today = kstToday(clock());
      const range = resolveDateRange(monthOf(today), today);
      await withLoggedInSession(credentials, signal, ({ history }) => {
        onNote('history:query');
        return history.queryCardHistory(credentials.cardSuffix, range);
      });
      return { ok: true };
    } catch (error) {
      return toFailure(error, secretsOf(credentials));
    }
  }

  async function collectItems(
    history: HistoryFetcher,
    request: CollectorCollectRequest,
    range: DateRange,
  ): Promise<CollectedItem[]> {
    onNote('history:query');
    const rows = await history.queryCardHistory(request.credentials.cardSuffix, range);
    const { items, droppedWithoutApprovalNo } = parseGridRows(rows, range.monthPrefix);
    if (droppedWithoutApprovalNo > 0) onNote(`rows:dropped-without-approval-no ${droppedWithoutApprovalNo}`);

    const known = new Set(request.knownApprovalNos);
    const unknown = items.map((item) => item.approvalNo).filter((approvalNo) => !known.has(approvalNo));
    onNote(`merchant:lookup ${unknown.length}`);
    const categories = await history.fetchCategories(unknown);

    // 서버에 올릴 모양(길이·범위)에 맞춘다. 맞지 않는 줄은 보내지 않고 개수만 알린다.
    const shaped = items.map((item) =>
      collectedItemSchema.safeParse({
        ...item,
        merchant: item.merchant.slice(0, MAX_MERCHANT_LENGTH),
        category: categories.get(item.approvalNo)?.slice(0, MAX_CATEGORY_LENGTH) ?? null,
      }),
    );
    const valid = shaped.flatMap((result) => (result.success ? [result.data] : []));
    if (valid.length < shaped.length) onNote(`rows:dropped-invalid ${shaped.length - valid.length}`);
    return valid;
  }

  async function collect(request: CollectorCollectRequest, signal: AbortSignal): Promise<CollectorCollectResult> {
    try {
      const range = resolveDateRange(request.month, request.today);
      const items = await withLoggedInSession(request.credentials, signal, ({ history }) =>
        collectItems(history, request, range),
      );
      return { ok: true, items };
    } catch (error) {
      return toFailure(error, secretsOf(request.credentials));
    }
  }

  /** 달마다 조회 화면을 새로 열므로 앞 달의 결과가 다음 달에 남지 않는다. */
  async function collectMonths(
    { credentials, months, today }: CollectorCollectMonthsRequest,
    sink: MonthSink,
    signal: AbortSignal,
  ): Promise<{ ok: true } | CollectorFailure> {
    try {
      await withLoggedInSession(credentials, signal, async ({ history }) => {
        for (const { month, knownApprovalNos } of months) {
          signal.throwIfAborted();
          sink.started(month);
          const range = resolveDateRange(month, today);
          const items = await collectItems(history, { credentials, month, today, knownApprovalNos }, range);
          signal.throwIfAborted();
          if (!(await sink.done(month, items))) return;
        }
      });
      return { ok: true };
    } catch (error) {
      return toFailure(error, secretsOf(credentials));
    }
  }

  async function capture(request: CollectorCaptureRequest, signal: AbortSignal): Promise<CollectorCaptureResult> {
    try {
      const range = resolveDateRange(request.month, request.today);
      const png = await withLoggedInSession(request.credentials, signal, async ({ session, history }) => {
        onNote('history:query');
        await history.queryCardHistory(request.credentials.cardSuffix, range);
        // 화면에 그 달의 조회 결과가 떠 있는 상태 그대로 전체를 찍는다.
        onNote('capture');
        return session.fullPageScreenshot();
      });
      if (png.length === 0) throw new SiteError('screenshot is empty');
      return { ok: true, png: new Uint8Array(png) };
    } catch (error) {
      return toFailure(error, secretsOf(request.credentials));
    }
  }

  return { verify, collect, collectMonths, capture };
}
