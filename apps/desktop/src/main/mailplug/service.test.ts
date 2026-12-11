import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { MailplugApplyInput, MailplugDoc, MailplugLeave, MailplugPerson } from '../../common/mailplug';
import { DAY_SEC } from '../../common/mailplug-leave';
import { fakeFs, fakeSafeStorage } from '../asana/test-fakes';
import { LIVE_TTL_MS } from './cache-rules';
import {
  createMailplugService,
  MAILPLUG_ACTING_MESSAGE,
  MAILPLUG_APPLY_UNSURE_MESSAGE,
  MAILPLUG_WITHDRAW_UNSURE_MESSAGE,
  MAILPLUG_BUSY_MESSAGE,
  MAILPLUG_FORM_GONE_MESSAGE,
  MAILPLUG_NO_HALF_MESSAGE,
  MAILPLUG_UNLINK_FAILED_MESSAGE,
  MAILPLUG_LOGIN_UNCONFIRMED_MESSAGE,
  type MailplugService,
} from './service';
import { LOGGED_OUT, siteFailed, siteOk, type CoreData, type LoginWindow, type MailplugSite } from './site-types';
import { createMailplugStore, type MailplugStore } from './store';

const USER = 'u1';
// 2026-12-10 10:00 (한국 시간)
const START = Date.parse('2026-12-10T01:00:00.000Z');

const ME = { employeeId: 7, name: '홍길동', position: '선임', department: '플랫폼팀' };
const PERSON: MailplugPerson = { userid: 'sky', name: '김하늘', position: '팀장', department: '플랫폼팀' };
const leave = (over: Partial<MailplugLeave> = {}): MailplugLeave => ({
  id: 1,
  name: '최민준',
  position: '선임',
  mine: false,
  form: '연차',
  from: '2026-12-24',
  to: '2026-12-24',
  kind: 'full',
  state: 'approve',
  ...over,
});
const doc = (over: Partial<MailplugDoc> = {}): MailplugDoc => ({
  id: 50,
  serial: '휴가-202612-00050',
  form: '연차',
  from: '2026-12-28',
  to: '2026-12-28',
  kind: 'full',
  spendSec: DAY_SEC,
  state: 'wait',
  approvers: ['김하늘'],
  reason: '',
  ...over,
});
const FORMS = [
  { id: 21471, name: '연차', annual: true, half: true },
  { id: 21476, name: '경조휴가', annual: false, half: true },
  { id: 21999, name: '종일만 되는 휴가', annual: false, half: false },
];
const ANNUAL_CHOICE = { index: 0, count: 3, name: '연차' };
const CORE: CoreData = {
  me: ME,
  forms: FORMS,
  annuals: [{ from: '2026-01-01', to: '2027-01-01', totalSec: 15 * DAY_SEC, usedSec: DAY_SEC, waitSec: 0, remainSec: 14 * DAY_SEC }],
  people: [PERSON],
  month: '2026-12',
  leaves: [leave()],
};
const APPLY: MailplugApplyInput = { formId: 21471, kind: 'full', from: '2026-12-28', to: '2026-12-28', reason: '', approvers: [PERSON], references: [] };

interface Harness {
  service: MailplugService;
  site: { [K in keyof MailplugSite]: ReturnType<typeof vi.fn> };
  store: MailplugStore;
  onChanged: ReturnType<typeof vi.fn>;
  clock: { at: number };
  /** 로그인 창을 닫는다. */
  closeWindow: () => void;
  window: LoginWindow & { cancel: ReturnType<typeof vi.fn>; finish: ReturnType<typeof vi.fn> };
}

function harness(): Harness {
  const clock = { at: START };
  let closeWindow = (): void => undefined;
  const window = {
    closed: new Promise<void>((resolve) => {
      closeWindow = resolve;
    }),
    cancel: vi.fn(),
    finish: vi.fn(),
  };
  const site = {
    core: vi.fn(async () => siteOk(CORE)),
    month: vi.fn(async () => siteOk([leave({ id: 2, from: '2027-01-05', to: '2027-01-05' })])),
    docs: vi.fn(async () => siteOk([doc()])),
    apply: vi.fn(async () => siteOk(null)),
    withdraw: vi.fn(async () => siteOk(null)),
    openLogin: vi.fn(async () => window),
    forget: vi.fn(async () => true),
    close: vi.fn(async () => undefined),
  };
  const store = createMailplugStore({ safeStorage: fakeSafeStorage(), fs: fakeFs().fs, dir: '/userData/mailplug' });
  const onChanged = vi.fn();
  const service = createMailplugService({ site, store, onChanged, now: () => new Date(clock.at) });
  return { service, site, store, onChanged, clock, closeWindow: () => closeWindow(), window };
}

/** 로그인 창을 띄우고 닫아, 확인까지 끝낸다. */
async function logIn(h: Harness): Promise<void> {
  await h.service.login(USER);
  h.closeWindow();
  await vi.waitFor(async () => expect((await h.service.account(USER)).phase).toBe('idle'));
}

describe('createMailplugService', () => {
  beforeEach(() => {
    vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
  });

  describe('account', () => {
    test('starts with no account', async () => {
      const h = harness();
      expect(await h.service.overview(USER)).toEqual({ status: 'none' });
      expect(await h.service.account(USER)).toEqual({ status: 'none', phase: 'idle', problem: null, verified: null });
    });

    test('opens a login window, then confirms the login once the window is closed', async () => {
      const h = harness();

      const opened = await h.service.login(USER);
      expect(opened).toMatchObject({ ok: true, data: { phase: 'browser', status: 'none' } });
      expect(h.site.core).not.toHaveBeenCalled();

      h.closeWindow();
      await vi.waitFor(async () => expect((await h.service.account(USER)).status).toBe('verified'));
      expect(await h.service.account(USER)).toEqual({
        status: 'verified',
        phase: 'idle',
        problem: null,
        verified: { name: '홍길동', department: '플랫폼팀', position: '선임', verifiedAt: new Date(START).toISOString(), checkedAt: new Date(START).toISOString() },
      });
      expect(h.onChanged).toHaveBeenCalled();
    });

    test('does not open a second window while one is open', async () => {
      const h = harness();
      await h.service.login(USER);
      await h.service.login(USER);
      expect(h.site.openLogin).toHaveBeenCalledTimes(1);
    });

    test('says why when the login could not be confirmed', async () => {
      const h = harness();
      h.site.core.mockResolvedValueOnce(LOGGED_OUT);
      await logIn(h);
      expect(await h.service.account(USER)).toMatchObject({ status: 'none', problem: MAILPLUG_LOGIN_UNCONFIRMED_MESSAGE });
    });

    test('reports a missing browser', async () => {
      const h = harness();
      h.site.openLogin.mockResolvedValueOnce(null);
      const result = await h.service.login(USER);
      expect(result.ok).toBe(false);
      expect((await h.service.account(USER)).phase).toBe('idle');
    });

    test('cancelling closes the window and skips the check', async () => {
      const h = harness();
      await h.service.login(USER);
      const view = await h.service.cancelLogin(USER);
      h.closeWindow();
      await Promise.resolve();

      expect(view.phase).toBe('idle');
      expect(h.window.cancel).toHaveBeenCalled();
      expect(h.site.core).not.toHaveBeenCalled();
    });

    test('finishing asks the window to close, shows checking at once and confirms when it has closed', async () => {
      const h = harness();
      await h.service.login(USER);

      const view = await h.service.finishLogin(USER);

      expect(view.phase).toBe('checking');
      expect(h.window.finish).toHaveBeenCalledTimes(1);
      expect(h.site.core).not.toHaveBeenCalled();

      h.closeWindow();
      await vi.waitFor(async () => expect((await h.service.account(USER)).phase).toBe('idle'));
      expect(h.site.core).toHaveBeenCalledTimes(1);
      expect((await h.service.account(USER)).status).toBe('verified');
    });

    test('finishing twice, or with no window open, does nothing more', async () => {
      const h = harness();
      expect((await h.service.finishLogin(USER)).phase).toBe('idle');

      await h.service.login(USER);
      await h.service.finishLogin(USER);
      await h.service.finishLogin(USER);

      expect(h.window.finish).toHaveBeenCalledTimes(1);
    });

    test('unlinking removes the login and the cached data but keeps the saved line', async () => {
      const h = harness();
      await logIn(h);
      await h.service.saveLine(USER, { approvers: [PERSON], references: [] });

      const result = await h.service.unlink(USER);

      expect(result).toMatchObject({ ok: true, data: { status: 'none', verified: null } });
      expect(h.site.forget).toHaveBeenCalledWith(USER);
      expect((await h.store.load(USER)).cache.annuals).toBeNull();
      expect(await h.service.line(USER)).toEqual({ approvers: [PERSON], references: [] });
    });

    test('stays linked when the login could not be removed from this PC', async () => {
      const h = harness();
      await logIn(h);
      h.site.forget.mockResolvedValueOnce(false);

      const result = await h.service.unlink(USER);

      expect(result).toMatchObject({ ok: false, error: { message: MAILPLUG_UNLINK_FAILED_MESSAGE } });
      expect(await h.service.overview(USER)).toEqual({ status: 'verified' });
    });

    test('a refresh that outlives an unlink does not bring the data back', async () => {
      const h = harness();
      await logIn(h);
      await h.service.unlink(USER);
      h.site.core.mockClear();

      expect(await h.service.status(USER, { month: '2026-12' })).toMatchObject({ ok: false, error: { code: 'MAILPLUG_NOT_VERIFIED' } });
      expect(h.site.core).not.toHaveBeenCalled();
    });

    test('forgetting a user removes everything including the line', async () => {
      const h = harness();
      await logIn(h);
      await h.service.saveLine(USER, { approvers: [PERSON], references: [] });
      await h.service.forget(USER);
      expect(await h.service.line(USER)).toBeNull();
      expect(await h.service.overview(USER)).toEqual({ status: 'none' });
    });
  });

  describe('status', () => {
    test('is locked before login and while the login window is open', async () => {
      const h = harness();
      expect(await h.service.status(USER, { month: '2026-12' })).toMatchObject({ ok: false, error: { code: 'MAILPLUG_NOT_VERIFIED' } });
      await h.service.login(USER);
      expect(await h.service.status(USER, { month: '2026-12' })).toMatchObject({
        ok: false,
        error: { code: 'MAILPLUG_BUSY', message: MAILPLUG_BUSY_MESSAGE },
      });
    });

    test('fetches what is missing, then serves the calendar with my waiting leave merged in', async () => {
      const h = harness();
      await logIn(h);

      const result = await h.service.status(USER, { month: '2026-12' });

      expect(result).toMatchObject({ ok: true, data: { month: '2026-12', department: '플랫폼팀', refreshing: false, problem: null } });
      if (!result.ok) return;
      expect(result.data.annual?.remainSec).toBe(14 * DAY_SEC);
      expect(result.data.leaves.map((entry) => [entry.id, entry.mine, entry.state])).toEqual([
        [1, false, 'approve'],
        [50, true, 'wait'],
      ]);
      // 로그인 확인 때 받은 근태 자료를 그대로 쓴다: 내 문서만 새로 받는다.
      expect(h.site.core).toHaveBeenCalledTimes(1);
      expect(h.site.docs).toHaveBeenCalledTimes(1);
    });

    test('serves fresh cache without touching mailplug', async () => {
      const h = harness();
      await logIn(h);
      await h.service.status(USER, { month: '2026-12' });
      h.site.core.mockClear();
      h.site.docs.mockClear();

      const again = await h.service.status(USER, { month: '2026-12' });

      expect(again).toMatchObject({ ok: true, data: { refreshing: false } });
      expect(h.site.core).not.toHaveBeenCalled();
      expect(h.site.docs).not.toHaveBeenCalled();
    });

    test('serves stale cache at once and refreshes behind, then announces the change', async () => {
      const h = harness();
      await logIn(h);
      await h.service.status(USER, { month: '2026-12' });
      h.clock.at += LIVE_TTL_MS + 1;
      h.onChanged.mockClear();
      h.site.core.mockClear();

      const stale = await h.service.status(USER, { month: '2026-12' });

      expect(stale).toMatchObject({ ok: true, data: { refreshing: true } });
      await vi.waitFor(() => expect(h.onChanged).toHaveBeenCalled());
      expect(h.site.core).toHaveBeenCalledTimes(1);
      expect(await h.service.status(USER, { month: '2026-12' })).toMatchObject({ ok: true, data: { refreshing: false } });
    });

    test('refreshes on demand even when the cache is fresh', async () => {
      const h = harness();
      await logIn(h);
      await h.service.status(USER, { month: '2026-12' });
      h.site.core.mockClear();

      const forced = await h.service.status(USER, { month: '2026-12', force: true });

      expect(forced).toMatchObject({ ok: true, data: { refreshing: true } });
      await vi.waitFor(() => expect(h.site.core).toHaveBeenCalledTimes(1));
    });

    test('does not hammer mailplug after a failed refresh, and shows the reason', async () => {
      const h = harness();
      await logIn(h);
      await h.service.status(USER, { month: '2026-12' });
      h.clock.at += LIVE_TTL_MS + 1;
      h.site.core.mockResolvedValue(siteFailed('메일플러그가 응답하지 않습니다.'));
      h.onChanged.mockClear();

      await h.service.status(USER, { month: '2026-12' });
      await vi.waitFor(() => expect(h.onChanged).toHaveBeenCalled());
      h.site.core.mockClear();
      const after = await h.service.status(USER, { month: '2026-12' });

      expect(after).toMatchObject({ ok: true, data: { refreshing: false, problem: '메일플러그가 응답하지 않습니다.' } });
      expect(h.site.core).not.toHaveBeenCalled();
    });

    test('loads another month through the calendar and keeps it', async () => {
      const h = harness();
      await logIn(h);

      const january = await h.service.status(USER, { month: '2027-01' });

      expect(january).toMatchObject({ ok: true, data: { month: '2027-01' } });
      expect(h.site.month).toHaveBeenCalledWith(USER, '2027-01', ME);
      await h.service.status(USER, { month: '2027-01' });
      expect(h.site.month).toHaveBeenCalledTimes(1);
    });

    test('refuses months too far away', async () => {
      const h = harness();
      await logIn(h);
      expect(await h.service.status(USER, { month: '2028-06' })).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
    });

    test('marks the account expired when mailplug no longer accepts the login', async () => {
      const h = harness();
      await logIn(h);
      h.site.docs.mockResolvedValueOnce(LOGGED_OUT);

      const result = await h.service.status(USER, { month: '2026-12' });

      expect(result).toMatchObject({ ok: false, error: { code: 'MAILPLUG_EXPIRED' } });
      expect(await h.service.overview(USER)).toEqual({ status: 'expired' });
      expect(await h.service.status(USER, { month: '2026-12' })).toMatchObject({ ok: false, error: { code: 'MAILPLUG_EXPIRED' } });
    });
  });

  describe('docs and people', () => {
    test('serves my documents with the current annual', async () => {
      const h = harness();
      await logIn(h);
      const result = await h.service.docs(USER, {});
      expect(result).toMatchObject({ ok: true, data: { docs: [doc()], refreshing: false } });
    });

    test('serves the people fetched at login', async () => {
      const h = harness();
      await logIn(h);
      expect(await h.service.people(USER)).toEqual({ ok: true, data: [PERSON] });
      expect(h.site.core).toHaveBeenCalledTimes(1);
    });
  });

  describe('apply and withdraw', () => {
    test('applies, then refetches my documents and the annual before answering', async () => {
      const h = harness();
      await logIn(h);
      await h.service.docs(USER, {});
      h.site.core.mockClear();
      h.site.docs.mockClear();
      h.site.docs.mockResolvedValueOnce(siteOk([doc(), doc({ id: 51 })]));

      const result = await h.service.apply(USER, APPLY);

      expect(result).toEqual({ ok: true, data: { ok: true } });
      expect(h.site.apply).toHaveBeenCalledWith(USER, APPLY, ANNUAL_CHOICE);
      expect(h.site.docs).toHaveBeenCalledTimes(1);
      expect(h.site.core).toHaveBeenCalledTimes(1);
      const docs = await h.service.docs(USER, {});
      expect(docs.ok && docs.data.docs.map((entry) => entry.id)).toEqual([50, 51]);
    });

    test('passes on the reason when mailplug refuses, and still refetches my documents', async () => {
      const h = harness();
      await logIn(h);
      await h.service.docs(USER, {});
      h.site.docs.mockClear();
      h.site.apply.mockResolvedValueOnce(siteFailed('메일플러그: 잔여 연차가 부족합니다.'));

      const result = await h.service.apply(USER, APPLY);

      expect(result).toMatchObject({ ok: false, error: { code: 'MAILPLUG_FAILED', message: '메일플러그: 잔여 연차가 부족합니다.' } });
      expect(h.site.docs).toHaveBeenCalledTimes(1);
    });

    test('counts an apply the screen gave up on as done when the document turned up', async () => {
      const h = harness();
      await logIn(h);
      await h.service.docs(USER, {});
      h.site.apply.mockResolvedValueOnce(siteFailed('신청 결과를 확인하지 못했습니다.'));
      h.site.docs.mockResolvedValueOnce(siteOk([doc(), doc({ id: 51 })]));

      expect(await h.service.apply(USER, APPLY)).toEqual({ ok: true, data: { ok: true } });
    });

    test('does not call an apply done when no new document turned up', async () => {
      const h = harness();
      await logIn(h);
      await h.service.docs(USER, {});

      const result = await h.service.apply(USER, APPLY);

      expect(result).toMatchObject({ ok: false, error: { code: 'MAILPLUG_FAILED', message: MAILPLUG_APPLY_UNSURE_MESSAGE } });
    });

    test('does not call a withdraw done while the document is still listed', async () => {
      const h = harness();
      await logIn(h);
      await h.service.docs(USER, {});

      const result = await h.service.withdraw(USER, 50);

      expect(result).toMatchObject({ ok: false, error: { message: MAILPLUG_WITHDRAW_UNSURE_MESSAGE } });
    });

    test('withdraws only a waiting document it knows', async () => {
      const h = harness();
      await logIn(h);
      h.site.docs.mockResolvedValueOnce(siteOk([doc(), doc({ id: 60, state: 'approve' })]));
      await h.service.docs(USER, {});

      expect(await h.service.withdraw(USER, 60)).toMatchObject({ ok: false, error: { code: 'MAILPLUG_FAILED' } });
      expect(await h.service.withdraw(USER, 999)).toMatchObject({ ok: false });
      expect(h.site.withdraw).not.toHaveBeenCalled();

      h.site.docs.mockResolvedValueOnce(siteOk([doc({ id: 60, state: 'approve' })]));
      expect(await h.service.withdraw(USER, 50)).toEqual({ ok: true, data: { ok: true } });
      expect(h.site.withdraw).toHaveBeenCalledWith(USER, doc());
    });

    test('tells the site which place in the type list to pick, and looks for a document of that type', async () => {
      const h = harness();
      await logIn(h);
      await h.service.docs(USER, {});
      const input = { ...APPLY, formId: 21476 };
      // 날짜와 구분은 같지만 종류가 다른 문서는 이 신청의 것이 아니다.
      h.site.docs.mockResolvedValueOnce(siteOk([doc(), doc({ id: 51 })]));

      expect(await h.service.apply(USER, input)).toMatchObject({ ok: false, error: { message: MAILPLUG_APPLY_UNSURE_MESSAGE } });
      expect(h.site.apply).toHaveBeenCalledWith(USER, input, { index: 1, count: 3, name: '경조휴가' });

      h.site.docs.mockResolvedValueOnce(siteOk([doc(), doc({ id: 51 }), doc({ id: 52, form: '경조휴가' })]));
      expect(await h.service.apply(USER, input)).toEqual({ ok: true, data: { ok: true } });
    });

    test('refuses a type it does not know and a half day the type does not allow, without touching mailplug', async () => {
      const h = harness();
      await logIn(h);

      expect(await h.service.apply(USER, { ...APPLY, formId: 1 })).toMatchObject({ ok: false, error: { message: MAILPLUG_FORM_GONE_MESSAGE } });
      expect(await h.service.apply(USER, { ...APPLY, formId: 21999, kind: 'am' })).toMatchObject({
        ok: false,
        error: { code: 'VALIDATION', message: MAILPLUG_NO_HALF_MESSAGE },
      });
      expect(h.site.apply).not.toHaveBeenCalled();
    });

    test('the documents view lists the types to choose from', async () => {
      const h = harness();
      await logIn(h);

      const docs = await h.service.docs(USER, {});

      expect(docs.ok && docs.data.forms).toEqual(FORMS);
    });

    test('does one apply at a time', async () => {
      const h = harness();
      await logIn(h);
      let finish: (value: ReturnType<typeof siteOk<null>>) => void = () => undefined;
      h.site.apply.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));

      const first = h.service.apply(USER, APPLY);
      await vi.waitFor(() => expect(h.site.apply).toHaveBeenCalledTimes(1));
      const second = await h.service.apply(USER, APPLY);
      finish(siteOk(null));

      expect(second).toMatchObject({ ok: false, error: { message: MAILPLUG_ACTING_MESSAGE } });
      expect(await first).toEqual({ ok: true, data: { ok: true } });
      expect(h.site.apply).toHaveBeenCalledTimes(1);
      h.site.docs.mockResolvedValueOnce(siteOk([doc(), doc({ id: 51 })]));
      expect(await h.service.apply(USER, APPLY)).toEqual({ ok: true, data: { ok: true } });
    });

    test('locks when the login expired in the middle of applying', async () => {
      const h = harness();
      await logIn(h);
      h.site.apply.mockResolvedValueOnce(LOGGED_OUT);
      expect(await h.service.apply(USER, APPLY)).toMatchObject({ ok: false, error: { code: 'MAILPLUG_EXPIRED' } });
      expect(await h.service.overview(USER)).toEqual({ status: 'expired' });
    });
  });
});
