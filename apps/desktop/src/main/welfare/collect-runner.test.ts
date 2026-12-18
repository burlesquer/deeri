import type { CollectorCollectMonthsRequest, CollectorCollectMonthsResult, CollectorFailure, CollectorMonthHandler, UserDto, WelfareAccountDto, WelfareCollectPlanDto } from '@deeri/shared';
import { describe, expect, it, vi } from 'vitest';
import { fail, ok, type Result } from '../../common/result';
import { createCollectRunner, type CollectApi } from './collect-runner';
import { COLLECT_INTERVAL_MS } from './collect-steps';
import type { StoredCredentials } from './credential-vault';

const TEAM = { id: 't1', department: '보안연구소', name: '디자인팀', code: 'ABC234', role: 'member', welfareManager: false, assetManager: false, parkingManager: false, weeklyReportManager: false } as const;
const USER: UserDto = {
  id: 'u1',
  loginId: 'deekee',
  nickname: '디키',
  name: '홍길동',
  slackId: 'U012AB3CD',
  character: { body: 0, hat: 0, face: 0, neck: 0 },
  team: TEAM,
  pendingJoin: null,
  operator: false,
};
const CARD_NUMBER = '1234567890123456';
const STORED: StoredCredentials = { loginId: 'deekee01', password: 'p@ss', cardSuffix: '3456', cardNumber: CARD_NUMBER, reported: true };
const CREDENTIALS = { loginId: 'deekee01', password: 'p@ss', cardSuffix: '3456' };
const ITEM = { approvalNo: '11112222', date: '2026-12-08', merchant: '김밥천국', amount: 8500, category: null };
const PLAN: WelfareCollectPlanDto = {
  blocked: false,
  today: '2026-12-09',
  collectMonths: ['2026-12'],
  backfillMonths: [],
  captureMonths: ['2026-11'],
  knownApprovalNos: { '2026-12': ['9999'] },
};
const account = (status: WelfareAccountDto['status'], loginFailures = 0): WelfareAccountDto => ({
  status,
  loginFailures,
  verified: null,
  lastFailure: null,
});
const failure = (reason: CollectorFailure['reason']): CollectorFailure => ({ ok: false, reason, detail: 'x'.repeat(400) });

function setup(overrides: { plan?: Result<WelfareCollectPlanDto>; stored?: StoredCredentials | null } = {}) {
  const state = { user: USER as UserDto | null, now: 1_800_000_000_000, stored: overrides.stored === undefined ? STORED : overrides.stored };
  const calls: string[] = [];
  const api = {
    plan: vi.fn(async () => overrides.plan ?? ok(PLAN)),
    upload: vi.fn(async (body: { month: string }) => {
      calls.push(`upload:${body.month}`);
      return ok({ newCount: 1, deferred: false });
    }),
    uploadCapture: vi.fn(async (body: { month: string }): Promise<Result<unknown>> => {
      calls.push(`uploadCapture:${body.month}`);
      return ok({ ok: true });
    }),
    reportFailure: vi.fn(async () => ok(account('verified', 1))),
    reportVerified: vi.fn(async () => ok(account('verified'))),
  } satisfies CollectApi;
  const collector = {
    collect: vi.fn(async (request: { month: string }) => {
      calls.push(`collect:${request.month}`);
      return { ok: true as const, items: [ITEM] } as { ok: true; items: (typeof ITEM)[] } | CollectorFailure;
    }),
    collectMonths: vi.fn(async (request: CollectorCollectMonthsRequest, onMonth: CollectorMonthHandler): Promise<CollectorCollectMonthsResult> => {
      calls.push('login');
      for (const { month } of request.months) if (!(await onMonth(month, [ITEM]))) break;
      return { ok: true };
    }),
    capture: vi.fn(async (request: { month: string }) => {
      calls.push(`capture:${request.month}`);
      return { ok: true as const, png: new Uint8Array([137, 80, 78, 71]) } as { ok: true; png: Uint8Array } | CollectorFailure;
    }),
  };
  const vault = {
    load: vi.fn(async () => state.stored),
    save: vi.fn(async (_id: string, next: StoredCredentials) => {
      state.stored = next;
      return true;
    }),
    remove: vi.fn(() => {
      state.stored = null;
    }),
  };
  const onChanged = vi.fn();
  const runner = createCollectRunner({ getUser: () => state.user, vault, collector, api, onChanged, now: () => state.now });
  return { runner, state, calls, api, collector, vault, onChanged };
}

describe('createCollectRunner', () => {
  it('collects each month, uploads it, then captures and uploads the capture, strictly in order', async () => {
    const { runner, calls, collector, api, onChanged } = setup();

    await runner.run();

    expect(calls).toEqual(['collect:2026-12', 'upload:2026-12', 'capture:2026-11', 'uploadCapture:2026-11']);
    expect(collector.collect).toHaveBeenCalledWith({ credentials: CREDENTIALS, month: '2026-12', today: '2026-12-09', knownApprovalNos: ['9999'] });
    expect(api.upload).toHaveBeenCalledWith({ month: '2026-12', items: [ITEM] });
    expect(api.uploadCapture).toHaveBeenCalledWith({ month: '2026-11', pngBase64: 'iVBORw==' });
    expect(onChanged).toHaveBeenCalledTimes(2);
  });

  it('never sends the login id or the password to the server', async () => {
    const { runner, api } = setup({ stored: { ...STORED, reported: false } });

    await runner.run();

    const sent = JSON.stringify([api.reportVerified.mock.calls, api.upload.mock.calls, api.uploadCapture.mock.calls]);
    expect(sent).not.toContain(STORED.password);
    expect(sent).not.toContain(STORED.loginId);
    expect(api.reportVerified).toHaveBeenCalledWith({ cardLoginIdMasked: 'de******', cardNumber: CARD_NUMBER });
    expect(JSON.stringify([api.upload.mock.calls, api.uploadCapture.mock.calls])).not.toContain(CARD_NUMBER);
  });

  it.each([
    ['no session', (state: { user: UserDto | null }) => void (state.user = null)],
    ['no team', (state: { user: UserDto | null }) => void (state.user = { ...USER, team: null })],
  ])('does nothing with %s', async (_name, arrange) => {
    const { runner, state, api, vault } = setup();
    arrange(state);

    await runner.run();

    expect(vault.load).not.toHaveBeenCalled();
    expect(api.plan).not.toHaveBeenCalled();
  });

  it('does nothing without credentials on this PC', async () => {
    const { runner, api, collector } = setup({ stored: null });

    await runner.run();

    expect(api.plan).not.toHaveBeenCalled();
    expect(collector.collect).not.toHaveBeenCalled();
  });

  it('does nothing when the plan says blocked, and stops asking until unblocked', async () => {
    const { runner, api, collector, onChanged } = setup({ plan: ok({ ...PLAN, blocked: true }) });

    await runner.run();
    await runner.run();

    expect(collector.collect).not.toHaveBeenCalled();
    expect(api.plan).toHaveBeenCalledTimes(1);
    expect(onChanged).toHaveBeenCalledTimes(1);

    runner.unblock('u1');
    await runner.run();
    expect(api.plan).toHaveBeenCalledTimes(2);
  });

  it('reports a failed login and stops the whole run at once', async () => {
    const { runner, collector, api, calls } = setup({ plan: ok({ ...PLAN, collectMonths: ['2026-11', '2026-12'] }) });
    collector.collect.mockResolvedValueOnce(failure('LOGIN_FAILED'));

    await runner.run();

    expect(calls).toEqual([]);
    expect(collector.collect).toHaveBeenCalledTimes(1);
    expect(collector.capture).not.toHaveBeenCalled();
    expect(api.reportFailure).toHaveBeenCalledWith({ reason: 'LOGIN_FAILED', detail: 'x'.repeat(300) });
  });

  it('pauses hourly work once the server answers that the account is now blocked', async () => {
    const { runner, collector, api } = setup();
    collector.collect.mockResolvedValueOnce(failure('LOGIN_FAILED'));
    api.reportFailure.mockResolvedValueOnce(ok(account('blocked', 3)));

    await runner.run();
    await runner.run();

    expect(collector.collect).toHaveBeenCalledTimes(1);
    expect(api.plan).toHaveBeenCalledTimes(1);
  });

  it('reports other failures too and does nothing else this run, but tries again next time', async () => {
    const { runner, collector, api } = setup();
    collector.collect.mockResolvedValueOnce(failure('SITE_ERROR'));

    await runner.run();
    expect(api.reportFailure).toHaveBeenCalledWith({ reason: 'SITE_ERROR', detail: 'x'.repeat(300) });
    expect(collector.capture).not.toHaveBeenCalled();

    await runner.run();
    expect(collector.collect).toHaveBeenCalledTimes(2);
    expect(collector.capture).toHaveBeenCalledTimes(1);
  });

  it('stops when a capture fails and reports it', async () => {
    const { runner, collector, api } = setup({ plan: ok({ ...PLAN, captureMonths: ['2026-10', '2026-11'] }) });
    collector.capture.mockResolvedValueOnce(failure('CARD_NOT_FOUND'));

    await runner.run();

    expect(collector.capture).toHaveBeenCalledTimes(1);
    expect(api.uploadCapture).not.toHaveBeenCalled();
    expect(api.reportFailure).toHaveBeenCalledTimes(1);
  });

  it('stops when an upload does not reach the server', async () => {
    const { runner, api, collector } = setup();
    api.upload.mockResolvedValueOnce(fail('NETWORK', 'offline') as never);

    await runner.run();

    expect(collector.capture).not.toHaveBeenCalled();
    expect(api.reportFailure).not.toHaveBeenCalled();
  });

  it('does not take the same refused capture again, and carries on with the rest', async () => {
    const { runner, api, collector } = setup({ plan: ok({ ...PLAN, captureMonths: ['2026-10', '2026-11'] }) });
    api.uploadCapture.mockResolvedValueOnce(fail('WELFARE_UPLOAD_REJECTED', 'too big'));

    await runner.run();
    expect(collector.capture).toHaveBeenCalledTimes(2);

    await runner.run();
    expect(collector.capture.mock.calls.map(([request]) => request.month)).toEqual(['2026-10', '2026-11', '2026-11']);
  });

  it('deletes the local credentials when the server no longer knows the account', async () => {
    const { runner, vault, collector, onChanged } = setup({ plan: fail('WELFARE_NOT_VERIFIED', 'gone') });

    await runner.run();

    expect(vault.remove).toHaveBeenCalledWith('u1');
    expect(collector.collect).not.toHaveBeenCalled();
    expect(onChanged).toHaveBeenCalled();
  });

  it('treats WELFARE_REVERIFY_REQUIRED like a blocked plan', async () => {
    const { runner, api, vault } = setup({ plan: fail('WELFARE_REVERIFY_REQUIRED', 'blocked') });

    await runner.run();
    await runner.run();

    expect(api.plan).toHaveBeenCalledTimes(1);
    expect(vault.remove).not.toHaveBeenCalled();
  });

  it('first tells the server about a verify it could not report earlier, and waits if it still cannot', async () => {
    const { runner, api, vault, state } = setup({ stored: { ...STORED, reported: false } });
    api.reportVerified.mockResolvedValueOnce(fail('NETWORK', 'offline') as never);

    await runner.run();
    expect(api.plan).not.toHaveBeenCalled();

    await runner.run();
    expect(vault.save).toHaveBeenCalledWith('u1', { ...STORED, reported: true });
    expect(state.stored?.reported).toBe(true);
    expect(api.plan).toHaveBeenCalledTimes(1);
  });

  it('collects with a suffix-only entry saved before the full card number was asked for', async () => {
    const { runner, collector, api } = setup({ stored: { ...STORED, cardNumber: null } });

    await runner.run();

    expect(collector.collect).toHaveBeenCalledWith(expect.objectContaining({ credentials: CREDENTIALS }));
    expect(api.reportVerified).not.toHaveBeenCalled();
  });

  it('gives only the last four digits of the card to the collector', async () => {
    const { runner, collector } = setup();

    await runner.run();

    expect(JSON.stringify([collector.collect.mock.calls, collector.capture.mock.calls])).not.toContain(CARD_NUMBER);
  });

  it('does not upload under another session when the user changes while collecting', async () => {
    const { runner, state, collector, api } = setup();
    collector.collect.mockImplementationOnce(async () => {
      state.user = { ...USER, id: 'u2' };
      return { ok: true, items: [ITEM] };
    });

    await runner.run();

    expect(api.upload).not.toHaveBeenCalled();
    expect(collector.capture).not.toHaveBeenCalled();
  });

  it('does not report a failure under another session either', async () => {
    const { runner, state, collector, api } = setup();
    collector.collect.mockImplementationOnce(async () => {
      state.user = null;
      return failure('LOGIN_FAILED');
    });

    await runner.run();

    expect(api.reportFailure).not.toHaveBeenCalled();
  });

  it('stops after the current step when cancelled', async () => {
    const { runner, collector, api } = setup();
    collector.collect.mockImplementationOnce(async () => {
      runner.cancel();
      return { ok: true, items: [ITEM] };
    });

    await runner.run();

    expect(api.upload).not.toHaveBeenCalled();
    expect(collector.capture).not.toHaveBeenCalled();
  });

  it('never runs two collections at once', async () => {
    const { runner, api } = setup();

    await Promise.all([runner.run(), runner.run()]);

    expect(api.plan).toHaveBeenCalledTimes(1);
  });

  it('runs when due: at once the first time, then only after an hour', async () => {
    const { runner, state, api } = setup();

    await runner.runIfDue();
    state.now += COLLECT_INTERVAL_MS - 1;
    await runner.runIfDue();
    expect(api.plan).toHaveBeenCalledTimes(1);

    state.now += 1;
    await runner.runIfDue();
    expect(api.plan).toHaveBeenCalledTimes(2);
  });
});

describe('filling old months', () => {
  const OLD = ['2026-11', '2026-10', '2026-09'];
  // 서버는 예전 앱을 위해 collectMonths에도 옛 달을 두 개 붙여 보낸다.
  const plan = ok({ ...PLAN, collectMonths: ['2026-12', '2026-11', '2026-10'], captureMonths: [], backfillMonths: OLD });

  it('does this month first, then every old month with one login, and refreshes the screens once at the end', async () => {
    const { runner, calls, collector, onChanged } = setup({ plan });

    await runner.run();

    expect(calls).toEqual(['collect:2026-12', 'upload:2026-12', 'login', 'upload:2026-11', 'upload:2026-10', 'upload:2026-09']);
    expect(collector.collect).toHaveBeenCalledTimes(1);
    expect(collector.collectMonths).toHaveBeenCalledTimes(1);
    expect(onChanged).toHaveBeenCalledTimes(2);
  });

  it('is not started when this month failed', async () => {
    const { runner, collector } = setup({ plan });
    collector.collect.mockResolvedValueOnce(failure('SITE_ERROR'));

    await runner.run();

    expect(collector.collectMonths).not.toHaveBeenCalled();
  });

  it('stops between months when cancelled, keeping what was uploaded', async () => {
    const { runner, api, calls } = setup({ plan });
    api.upload.mockImplementation(async ({ month }) => {
      calls.push(`upload:${month}`);
      if (month === '2026-11') runner.cancel();
      return ok({ newCount: 0, deferred: false });
    });

    await runner.run();

    expect(calls).toEqual(['collect:2026-12', 'upload:2026-12', 'login', 'upload:2026-11']);
    expect(api.reportFailure).not.toHaveBeenCalled();
  });

  it('stops when an upload does not reach the server', async () => {
    const { runner, api } = setup({ plan });
    api.upload.mockResolvedValueOnce(ok({ newCount: 0, deferred: false })).mockResolvedValueOnce(fail('NETWORK', 'offline') as never);

    await runner.run();

    expect(api.upload).toHaveBeenCalledTimes(2);
  });

  it('reports a month the server refuses and carries on with the rest', async () => {
    const { runner, api } = setup({ plan });
    api.upload.mockResolvedValueOnce(ok({ newCount: 0, deferred: false })).mockResolvedValueOnce(fail('WELFARE_UPLOAD_REJECTED', 'twice') as never);

    await runner.run();

    expect(api.reportFailure).toHaveBeenCalledTimes(1);
    expect(api.reportFailure).toHaveBeenCalledWith({ reason: 'SITE_ERROR', detail: 'upload refused: WELFARE_UPLOAD_REJECTED', month: '2026-11' });
    expect(api.upload.mock.calls.map(([body]) => body.month)).toEqual(['2026-12', '2026-11', '2026-10', '2026-09']);
  });

  it('tells the server which month failed', async () => {
    const { runner, collector, api } = setup({ plan });
    collector.collectMonths.mockResolvedValueOnce({ ...failure('SITE_ERROR'), month: '2026-10' });

    await runner.run();

    expect(api.reportFailure).toHaveBeenCalledWith({ reason: 'SITE_ERROR', detail: 'x'.repeat(300), month: '2026-10' });
  });

  it('keeps quiet about a site error before the first month, but never about a failed login', async () => {
    const { runner, collector, api } = setup({ plan });
    collector.collectMonths.mockResolvedValueOnce({ ...failure('SITE_ERROR'), month: null });
    await runner.run();
    expect(api.reportFailure).not.toHaveBeenCalled();

    collector.collectMonths.mockResolvedValueOnce({ ...failure('LOGIN_FAILED'), month: null });
    await runner.run();
    expect(api.reportFailure).toHaveBeenCalledWith({ reason: 'LOGIN_FAILED', detail: 'x'.repeat(300) });
  });
});
