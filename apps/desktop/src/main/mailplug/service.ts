import {
  MAILPLUG_MONTH_REACH,
  type MailplugAccountView,
  type MailplugApplyInput,
  type MailplugDoc,
  type MailplugDocsQuery,
  type MailplugDocsView,
  type MailplugLine,
  type MailplugLoginPhase,
  type MailplugOverview,
  type MailplugPerson,
  type MailplugStatus,
  type MailplugStatusQuery,
  type MailplugStatusView,
} from '../../common/mailplug';
import { currentAnnual } from '../../common/mailplug-leave';
import { fail, ok, type Result } from '../../common/result';
import { canRetry, keepMonths, liveFresh, monthFresh, settledFresh } from './cache-rules';
import { waitingLeaves, type MailplugMe } from './mapping';
import { BROWSER_MISSING_MESSAGE, SITE_ERROR_MESSAGE, type CoreData, type LoginWindow, type MailplugSite, type SiteResult } from './site-types';
import { EMPTY_CACHE, type MailplugCache, type MailplugStore, type StoredMailplug, type StoredMailplugAccount } from './store';

export const MAILPLUG_NOT_VERIFIED_MESSAGE = '메일플러그 계정을 먼저 인증해 주세요.';
export const MAILPLUG_EXPIRED_MESSAGE = '메일플러그 로그인이 풀렸습니다. 다시 로그인해 주세요.';
export const MAILPLUG_BUSY_MESSAGE = '메일플러그 로그인 창이 열려 있습니다. 로그인을 마친 뒤 다시 시도해 주세요.';
export const MAILPLUG_LOGIN_UNCONFIRMED_MESSAGE =
  '로그인이 확인되지 않았습니다. 「로그인 상태 유지」를 체크하고 다시 로그인해 주세요.';
export const MAILPLUG_MONTH_RANGE_MESSAGE = '그 달은 볼 수 없습니다.';
export const MAILPLUG_DOC_GONE_MESSAGE = '철회할 수 있는 문서가 아닙니다. 목록을 새로 고쳐 주세요.';
export const MAILPLUG_APPLY_UNSURE_MESSAGE = '신청이 접수됐는지 확인하지 못했습니다. 내 신청 목록에 없으면 다시 신청해 주세요.';
export const MAILPLUG_WITHDRAW_UNSURE_MESSAGE = '철회했는지 확인하지 못했습니다. 문서가 목록에 남아 있습니다. 메일플러그에서 직접 확인해 주세요.';
export const MAILPLUG_FORM_GONE_MESSAGE = '고른 휴가 종류를 메일플러그에서 찾지 못했습니다. 신청 화면을 다시 열어 주세요.';
export const MAILPLUG_NO_HALF_MESSAGE = '이 휴가는 반차로 낼 수 없습니다.';
export const MAILPLUG_ACTING_MESSAGE = '앞서 누른 신청이나 철회를 처리하고 있습니다. 끝난 뒤 다시 시도해 주세요.';
export const MAILPLUG_UNLINK_FAILED_MESSAGE =
  '이 PC에 남은 메일플러그 로그인을 지우지 못했습니다. 로그인 창이 열려 있으면 닫고 다시 시도해 주세요.';
export const MAILPLUG_SAVE_FAILED_MESSAGE = '이 PC에 저장하지 못했습니다. 다시 시도해 주세요.';

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const MONTH_LENGTH = 7;

/** 새로 받을 자료의 단위: core 근태 화면(남은 연차, 구성원, 이번 달) / docs 내 신청 문서 / month:YYYY-MM 그 달의 팀 휴가 */
type Unit = 'core' | 'docs' | `month:${string}`;

interface LoginState {
  phase: MailplugLoginPhase;
  problem: string | null;
  window: LoginWindow | null;
}
const IDLE: LoginState = { phase: 'idle', problem: null, window: null };

export interface MailplugServiceOptions {
  site: MailplugSite;
  store: MailplugStore;
  /** 계정 상태나 보관한 자료가 바뀌었다: 두 창에 mailplug:changed를 알린다. */
  onChanged: () => void;
  now?: () => Date;
}

export interface MailplugService {
  /** 메뉴의 느낌표와 잠금에 쓰는 상태. 메일플러그에 묻지 않고 이 PC에 적어 둔 것만 본다. */
  overview(userId: string): Promise<MailplugOverview>;
  account(userId: string): Promise<MailplugAccountView>;
  /** 로그인 창을 띄운다. 창이 닫히면 로그인을 확인하고 mailplug:changed로 알린다. */
  login(userId: string): Promise<Result<MailplugAccountView>>;
  /** 「로그인 완료」: 로그인 창을 닫게 하고 확인 중으로 넘어간다. 창이 닫히면 로그인을 확인한다. */
  finishLogin(userId: string): Promise<MailplugAccountView>;
  cancelLogin(userId: string): Promise<MailplugAccountView>;
  /** 인증 해제: 이 PC의 로그인과 불러온 자료를 지운다. 저장한 결재선은 남긴다. */
  unlink(userId: string): Promise<Result<MailplugAccountView>>;
  status(userId: string, query: MailplugStatusQuery): Promise<Result<MailplugStatusView>>;
  docs(userId: string, query: MailplugDocsQuery): Promise<Result<MailplugDocsView>>;
  people(userId: string): Promise<Result<readonly MailplugPerson[]>>;
  line(userId: string): Promise<MailplugLine | null>;
  saveLine(userId: string, line: MailplugLine): Promise<Result<MailplugLine>>;
  apply(userId: string, input: MailplugApplyInput): Promise<Result<{ ok: true }>>;
  withdraw(userId: string, id: number): Promise<Result<{ ok: true }>>;
  /** 탈퇴한 사용자의 로그인과 자료를 이 PC에서 모두 지운다. */
  forget(userId: string): Promise<void>;
  /** 앱을 끌 때: 돌던 브라우저를 닫는다. */
  dispose(): Promise<void>;
}

const statusOf = (account: StoredMailplugAccount | null): MailplugStatus =>
  account === null ? 'none' : account.expired ? 'expired' : 'verified';

const toAccountView = (stored: StoredMailplug, login: LoginState): MailplugAccountView => ({
  status: statusOf(stored.account),
  phase: login.phase,
  problem: login.problem,
  verified: stored.account && {
    name: stored.account.name,
    department: stored.account.department,
    position: stored.account.position,
    verifiedAt: stored.account.verifiedAt,
    checkedAt: stored.account.checkedAt,
  },
});

const toMe = (account: StoredMailplugAccount): MailplugMe => ({
  employeeId: account.employeeId,
  name: account.name,
  position: account.position,
  department: account.department,
});

const monthIndex = (month: string): number => Number(month.slice(0, 4)) * 12 + Number(month.slice(5, MONTH_LENGTH)) - 1;
const iso = (at: number): string => new Date(at).toISOString();
/** 받은 시각들 가운데 가장 이른 것. 낡은 것으로 쳐 둔(0) 것은 빼고, 남는 것이 없으면 fallback */
const oldest = (ats: readonly number[], fallback: number): number => {
  const real = ats.filter((at) => at > 0);
  return real.length > 0 ? Math.min(...real) : fallback;
};

/** 근태 화면에서 받은 것을 보관함에 넣는다. 받은 계정이 다른 사람이면 예전 자료는 버린다. */
function withCore(stored: StoredMailplug, core: CoreData, at: number, loggedIn: boolean): StoredMailplug {
  const known = stored.account;
  const same = known?.employeeId === core.me.employeeId;
  const cache = same ? stored.cache : EMPTY_CACHE;
  return {
    ...stored,
    account: {
      ...core.me,
      verifiedAt: known && same && !loggedIn ? known.verifiedAt : iso(at),
      checkedAt: iso(at),
      expired: false,
    },
    cache: {
      ...cache,
      annuals: { at, data: core.annuals },
      forms: core.forms,
      people: { at, data: core.people },
      months: keepMonths(cache.months, core.month, { at, leaves: core.leaves }),
    },
  };
}

/** 신청하거나 철회한 뒤: 남은 연차, 내 문서, 달력을 모두 낡은 것으로 친다(다음에 볼 때 새로 받는다). */
const stale = (cache: MailplugCache): MailplugCache => ({
  ...cache,
  annuals: cache.annuals && { ...cache.annuals, at: 0 },
  docs: cache.docs && { ...cache.docs, at: 0 },
  months: Object.fromEntries(Object.entries(cache.months).map(([month, entry]) => [month, { ...entry, at: 0 }])),
});

/**
 * 메일플러그 연차. 화면에는 이 PC에 보관해 둔 자료를 먼저 보여 주고, 낡았으면 뒤에서 새로 받아 알린다.
 * 메일플러그가 로그인을 받아 주지 않으면 계정을 "재인증 필요"로 표시해 두고 메뉴를 잠근다.
 */
export function createMailplugService({ site, store, onChanged, now = () => new Date() }: MailplugServiceOptions): MailplugService {
  const logins = new Map<string, LoginState>();
  const failures = new Map<string, { at: number; message: string }>();
  const running = new Map<string, Promise<Result<null>>>();
  /** 뒤에서 새로 받기를 시작한 시각 (사용자와 단위별) */
  const attempts = new Map<string, number>();
  /** 로그인 시도의 차례. 취소하거나 해제하면 올라가, 앞선 시도가 뒤늦게 상태를 덮어쓰지 못한다. */
  const turns = new Map<string, number>();
  const nextTurn = (userId: string): number => {
    const turn = (turns.get(userId) ?? 0) + 1;
    turns.set(userId, turn);
    return turn;
  };
  /** 신청이나 철회를 하고 있는 사용자: 한 번에 하나만 한다. */
  const acting = new Set<string>();
  let writes: Promise<unknown> = Promise.resolve();

  const loginOf = (userId: string): LoginState => logins.get(userId) ?? IDLE;
  const setLogin = (userId: string, patch: Partial<LoginState>): void => {
    logins.set(userId, { ...loginOf(userId), ...patch });
  };
  const thisMonth = (): string => new Date(now().getTime() + KST_OFFSET_MS).toISOString().slice(0, MONTH_LENGTH);

  /** 보관함을 고쳐 쓴다. 겹쳐 들어온 변경이 서로를 덮지 않게 한 줄로 세운다. */
  const update = (userId: string, change: (stored: StoredMailplug) => StoredMailplug): Promise<boolean> => {
    const run = writes.then(async () => store.save(userId, change(await store.load(userId))));
    writes = run.catch(() => undefined);
    return run;
  };

  /** 로그인이 풀렸다: 표시해 두고 메뉴를 잠근다. */
  const expire = async (userId: string): Promise<Result<never>> => {
    // 그사이 해제했거나 탈퇴한 사람의 파일을 다시 만들지 않는다.
    if ((await store.load(userId)).account) {
      await update(userId, (stored) => (stored.account ? { ...stored, account: { ...stored.account, expired: true } } : stored));
    }
    onChanged();
    return fail('MAILPLUG_EXPIRED', MAILPLUG_EXPIRED_MESSAGE);
  };

  /** 화면에서 한 일의 결과를 우리 결과로 바꾼다. 받은 자료는 keep으로 보관한다. */
  const settle = async <T>(userId: string, result: SiteResult<T>, keep: (data: T, at: number) => Promise<unknown>): Promise<Result<null>> => {
    if (result.kind === 'logged-out') return expire(userId);
    if (result.kind === 'failed') return fail('MAILPLUG_FAILED', result.message);
    await keep(result.data, now().getTime());
    return ok(null);
  };

  const fetchUnit = async (userId: string, unit: Unit): Promise<Result<null>> => {
    // 그사이 인증을 해제했거나 탈퇴했으면 더 받지 않는다: 지운 프로필과 자료가 되살아난다.
    const account = (await store.load(userId)).account;
    if (!account) return fail('MAILPLUG_NOT_VERIFIED', MAILPLUG_NOT_VERIFIED_MESSAGE);
    if (unit === 'core') {
      return settle(userId, await site.core(userId), (core, at) => update(userId, (stored) => withCore(stored, core, at, false)));
    }
    if (unit === 'docs') {
      return settle(userId, await site.docs(userId), (docs, at) =>
        update(userId, (stored) => ({ ...stored, cache: { ...stored.cache, docs: { at, data: docs } } })),
      );
    }
    const month = unit.slice('month:'.length);
    return settle(userId, await site.month(userId, month, toMe(account)), (leaves, at) =>
      update(userId, (stored) => ({
        ...stored,
        cache: { ...stored.cache, months: keepMonths(stored.cache.months, month, { at, leaves }) },
      })),
    );
  };

  /** 단위들을 차례로 새로 받는다. 같은 것을 받는 중이면 그 일에 얹힌다. */
  const refresh = (userId: string, units: readonly Unit[]): Promise<Result<null>> => {
    const key = `${userId}|${units.join(',')}`;
    const known = running.get(key);
    if (known) return known;
    const run = (async (): Promise<Result<null>> => {
      for (const unit of units) {
        const result = await fetchUnit(userId, unit);
        if (!result.ok) {
          failures.set(userId, { at: now().getTime(), message: result.error.message });
          return result;
        }
      }
      failures.delete(userId);
      return ok(null);
    })().finally(() => running.delete(key));
    running.set(key, run);
    return run;
  };

  /** 연차 화면을 쓸 수 있는 상태인지 본다. */
  const ready = async (userId: string): Promise<Result<StoredMailplug & { account: StoredMailplugAccount }>> => {
    if (loginOf(userId).phase !== 'idle') return fail('MAILPLUG_BUSY', MAILPLUG_BUSY_MESSAGE);
    const stored = await store.load(userId);
    if (!stored.account) return fail('MAILPLUG_NOT_VERIFIED', MAILPLUG_NOT_VERIFIED_MESSAGE);
    if (stored.account.expired) return fail('MAILPLUG_EXPIRED', MAILPLUG_EXPIRED_MESSAGE);
    return ok({ ...stored, account: stored.account });
  };

  interface Plan<T> {
    /** 낡아서 새로 받을 단위들 */
    units: readonly Unit[];
    /** 보관해 둔 것으로 화면을 그린다. 아직 없는 자료가 있으면 null */
    build: (stored: StoredMailplug, refreshing: boolean, problem: string | null) => T | null;
  }

  /** 보관해 둔 것이 있으면 바로 주고 뒤에서 새로 받는다. 없으면 받아 올 때까지 기다린다. */
  const serve = async <T>(userId: string, force: boolean, plan: (stored: StoredMailplug) => Plan<T>): Promise<Result<T>> => {
    const state = await ready(userId);
    if (!state.ok) return state;
    const { units, build } = plan(state.data);
    const failure = failures.get(userId) ?? null;
    const at = now().getTime();
    const key = `${userId}|${units.join(',')}`;
    // 방금 같은 것을 받으려 했으면(성공했어도) 스스로는 다시 받지 않는다: 받아도 낡은 채인 자료가 화면과 맞물려 끝없이 돌지 않게 한다.
    const allowed = force || (canRetry(failure?.at ?? null, at) && canRetry(attempts.get(key) ?? null, at));
    const wanted = units.length > 0 && allowed;
    // 실패한 이유는 받을 것이 남아 있을 때만 보여 준다.
    const cached = build(state.data, wanted, wanted || units.length === 0 ? null : (failure?.message ?? null));
    if (cached !== null) {
      if (wanted) {
        attempts.set(key, at);
        void refresh(userId, units)
          .catch(() => failures.set(userId, { at: now().getTime(), message: SITE_ERROR_MESSAGE }))
          .finally(onChanged);
      }
      return ok(cached);
    }
    const fetched = await refresh(userId, units);
    if (!fetched.ok) return fetched;
    const fresh = build(await store.load(userId), false, null);
    return fresh === null ? fail('MAILPLUG_FAILED', SITE_ERROR_MESSAGE) : ok(fresh);
  };

  const statusPlan = (stored: StoredMailplug, month: string, force: boolean): Plan<MailplugStatusView> => {
    const { cache } = stored;
    const [at, current] = [now().getTime(), thisMonth()];
    const monthUnit: Unit = month === current ? 'core' : `month:${month}`;
    const units = new Set<Unit>();
    if (force || !liveFresh(cache.annuals, at) || !settledFresh(cache.people, at)) units.add('core');
    if (force || !liveFresh(cache.docs, at)) units.add('docs');
    if (force || !monthFresh(cache.months[month], month, current, at)) units.add(monthUnit);
    return {
      units: [...units],
      build: (latest, refreshing, problem) => {
        const { annuals, docs, months } = latest.cache;
        const shown = months[month];
        if (!annuals || !docs || !shown || !latest.account) return null;
        const me = toMe(latest.account);
        const teamIds = new Set(shown.leaves.map((leave) => leave.id));
        const waiting = waitingLeaves(docs.data, month, me).filter((leave) => !teamIds.has(leave.id));
        return {
          month,
          department: me.department,
          annual: currentAnnual(annuals.data, new Date(now().getTime() + KST_OFFSET_MS).toISOString().slice(0, 10)),
          leaves: [...shown.leaves, ...waiting],
          fetchedAt: iso(oldest([annuals.at, docs.at, shown.at], now().getTime())),
          refreshing,
          problem,
        };
      },
    };
  };

  const docsPlan = (stored: StoredMailplug, force: boolean): Plan<MailplugDocsView> => {
    const at = now().getTime();
    const units: Unit[] = [];
    if (force || !liveFresh(stored.cache.annuals, at) || !settledFresh(stored.cache.people, at) || !stored.cache.forms) units.push('core');
    if (force || !liveFresh(stored.cache.docs, at)) units.push('docs');
    return {
      units,
      build: (latest, refreshing, problem) => {
        const { annuals, docs, forms } = latest.cache;
        if (!annuals || !docs || !forms) return null;
        const today = new Date(now().getTime() + KST_OFFSET_MS).toISOString().slice(0, 10);
        return { docs: docs.data, forms, annual: currentAnnual(annuals.data, today), fetchedAt: iso(oldest([docs.at], now().getTime())), refreshing, problem };
      },
    };
  };

  /** 로그인 창이 닫혔다: 로그인이 됐는지 근태 화면을 열어 확인한다. */
  const confirmLogin = async (userId: string, turn: number): Promise<void> => {
    // 취소했거나 해제했거나 그사이 다른 창을 새로 띄웠으면 이 창의 일은 끝났다.
    const current = (): boolean => turns.get(userId) === turn;
    if (!current()) return;
    setLogin(userId, { phase: 'checking', window: null });
    onChanged();
    let problem: string | null = SITE_ERROR_MESSAGE;
    try {
      const result = await site.core(userId);
      if (!current()) return;
      const at = now().getTime();
      if (result.kind === 'ok') {
        await update(userId, (stored) => withCore(stored, result.data, at, true));
        failures.delete(userId);
      }
      problem = result.kind === 'ok' ? null : result.kind === 'failed' ? result.message : MAILPLUG_LOGIN_UNCONFIRMED_MESSAGE;
    } finally {
      // 확인하다 오류가 나도 "확인 중"에 멈춰 있지 않는다.
      if (current()) {
        logins.set(userId, { phase: 'idle', problem, window: null });
        onChanged();
      }
    }
  };

  /** 보관한 자료를 낡은 것으로 치고, 내 문서와 남은 연차를 바로 새로 받는다. 새로 받은 내 문서를 돌려준다(못 받았으면 null). */
  const reload = async (userId: string): Promise<readonly MailplugDoc[] | null> => {
    await update(userId, (stored) => ({ ...stored, cache: stale(stored.cache) }));
    const refreshed = await refresh(userId, ['docs', 'core']);
    onChanged();
    const docs = (await store.load(userId)).cache.docs;
    return refreshed.ok || (docs && docs.at > 0) ? (docs?.data ?? null) : null;
  };

  /**
   * 신청·철회를 한 번에 하나씩만 한다. 화면이 연달아 보내도 메일플러그에는 한 번만 간다.
   * 화면이 알려 준 결과만 믿지 않고, 끝난 뒤 내 문서를 새로 받아 정말 그렇게 됐는지(done) 확인한다:
   * 됐으면 성공, 화면은 됐다는데 문서에 없으면 "확인 못 함", 문서를 새로 받지 못했으면 화면의 결과를 따른다.
   */
  const act = async (
    userId: string,
    job: () => Promise<SiteResult<null>>,
    done: ((docs: readonly MailplugDoc[]) => boolean) | null,
    unsure: string,
  ): Promise<Result<{ ok: true }>> => {
    if (acting.has(userId)) return fail('MAILPLUG_FAILED', MAILPLUG_ACTING_MESSAGE);
    acting.add(userId);
    try {
      const result = await job();
      if (result.kind === 'logged-out') return await expire(userId);
      // 실패했다고 해도 메일플러그에는 들어갔을 수 있다: 목록을 새로 받아 화면이 낡은 것을 보여 주지 않게 한다.
      const docs = await reload(userId);
      if (docs !== null && done?.(docs)) return ok({ ok: true });
      if (result.kind === 'failed') return fail('MAILPLUG_FAILED', result.message);
      const state = await ready(userId);
      if (!state.ok) return state;
      return docs === null || done === null ? ok({ ok: true }) : fail('MAILPLUG_FAILED', unsure);
    } finally {
      acting.delete(userId);
    }
  };

  const account = async (userId: string): Promise<MailplugAccountView> => toAccountView(await store.load(userId), loginOf(userId));

  return {
    overview: async (userId) => ({ status: statusOf((await store.load(userId)).account) }),
    account,
    async login(userId) {
      if (loginOf(userId).phase !== 'idle') return ok(await account(userId));
      // 창을 띄우는 사이 또 누르지 못하게 먼저 표시한다.
      const turn = nextTurn(userId);
      setLogin(userId, { phase: 'browser', problem: null, window: null });
      const window = await site.openLogin(userId).catch(() => null);
      // 창을 띄우는 사이 취소했거나 해제했다: 뒤늦게 뜬 창은 닫는다.
      if (turns.get(userId) !== turn) {
        window?.cancel();
        return ok(await account(userId));
      }
      if (!window) {
        logins.set(userId, { ...IDLE, problem: BROWSER_MISSING_MESSAGE });
        return fail('MAILPLUG_FAILED', BROWSER_MISSING_MESSAGE);
      }
      setLogin(userId, { window });
      void window.closed.then(() => confirmLogin(userId, turn)).catch(() => undefined);
      onChanged();
      return ok(await account(userId));
    },
    async finishLogin(userId) {
      const state = loginOf(userId);
      // 창이 떠 있을 때만 받는다(띄우는 중이거나 이미 확인 중이면 그대로 둔다).
      if (state.phase !== 'browser' || !state.window) return account(userId);
      // 창은 조금 뒤에 닫힌다. 그동안 다시 누르지 못하게 먼저 확인 중으로 바꾼다.
      setLogin(userId, { phase: 'checking' });
      state.window.finish();
      onChanged();
      return account(userId);
    },
    async cancelLogin(userId) {
      const { window } = loginOf(userId);
      nextTurn(userId);
      logins.set(userId, IDLE);
      window?.cancel();
      onChanged();
      return account(userId);
    },
    async unlink(userId) {
      const { window } = loginOf(userId);
      nextTurn(userId);
      logins.set(userId, IDLE);
      window?.cancel();
      failures.delete(userId);
      // 로그인이 디스크에 남았으면 해제됐다고 하지 않는다.
      if (!(await site.forget(userId))) return fail('MAILPLUG_FAILED', MAILPLUG_UNLINK_FAILED_MESSAGE);
      await update(userId, (stored) => ({ account: null, line: stored.line, cache: EMPTY_CACHE }));
      onChanged();
      return ok(await account(userId));
    },
    async status(userId, { month, force = false }) {
      if (Math.abs(monthIndex(month) - monthIndex(thisMonth())) > MAILPLUG_MONTH_REACH) {
        return fail('VALIDATION', MAILPLUG_MONTH_RANGE_MESSAGE);
      }
      return serve(userId, force, (stored) => statusPlan(stored, month, force));
    },
    docs: (userId, { force = false }) => serve(userId, force, (stored) => docsPlan(stored, force)),
    people: (userId) =>
      serve<readonly MailplugPerson[]>(userId, false, (stored) => ({
        units: settledFresh(stored.cache.people, now().getTime()) ? [] : ['core'],
        build: (latest) => latest.cache.people?.data ?? null,
      })),
    line: async (userId) => (await store.load(userId)).line,
    async saveLine(userId, line) {
      const saved = await update(userId, (stored) => ({ ...stored, line }));
      return saved ? ok(line) : fail('MAILPLUG_FAILED', MAILPLUG_SAVE_FAILED_MESSAGE);
    },
    async apply(userId, input) {
      const state = await ready(userId);
      if (!state.ok) return state;
      const forms = state.data.cache.forms ?? [];
      const index = forms.findIndex((entry) => entry.id === input.formId);
      const form = forms[index];
      if (!form) return fail('MAILPLUG_FAILED', MAILPLUG_FORM_GONE_MESSAGE);
      if (input.kind !== 'full' && !form.half) return fail('VALIDATION', MAILPLUG_NO_HALF_MESSAGE);
      const choice = { index, count: forms.length, name: form.name };
      // 신청 전의 내 문서를 모르면 무엇이 새로 생겼는지 가릴 수 없다: 그때는 화면의 결과를 따른다.
      const before = state.data.cache.docs;
      const known = new Set((before?.data ?? []).map((doc) => doc.id));
      const created = (docs: readonly MailplugDoc[]): boolean =>
        docs.some(
          (doc) =>
            !known.has(doc.id) &&
            doc.state !== 'reject' &&
            doc.form === form.name &&
            doc.from === input.from &&
            doc.to === input.to &&
            doc.kind === input.kind,
        );
      return act(userId, () => site.apply(userId, input, choice), before ? created : null, MAILPLUG_APPLY_UNSURE_MESSAGE);
    },
    async withdraw(userId, id) {
      const state = await ready(userId);
      if (!state.ok) return state;
      const doc = state.data.cache.docs?.data.find((entry) => entry.id === id && entry.state === 'wait');
      if (!doc) return fail('MAILPLUG_FAILED', MAILPLUG_DOC_GONE_MESSAGE);
      const gone = (docs: readonly MailplugDoc[]): boolean => docs.every((entry) => entry.id !== id);
      return act(userId, () => site.withdraw(userId, doc), gone, MAILPLUG_WITHDRAW_UNSURE_MESSAGE);
    },
    async forget(userId) {
      loginOf(userId).window?.cancel();
      nextTurn(userId);
      logins.delete(userId);
      failures.delete(userId);
      await site.forget(userId);
      await writes;
      store.remove(userId);
    },
    dispose: () => site.close(),
  };
}
