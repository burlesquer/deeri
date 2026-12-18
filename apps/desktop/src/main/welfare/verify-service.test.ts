import type { CollectorVerifyResult, UserDto, WelfareAccountDto } from '@deeri/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fail, ok, type Result } from '../../common/result';
import type { StoredCredentials } from './credential-vault';
import { createVerifyService } from './verify-service';

const USER: UserDto = {
  id: 'u1',
  loginId: 'deekee',
  nickname: '디키',
  name: '홍길동',
  slackId: 'U012AB3CD',
  character: { body: 0, hat: 0, face: 0, neck: 0 },
  team: { id: 't1', department: '보안연구소', name: '디자인팀', code: 'ABC234', role: 'member', welfareManager: false, assetManager: false, parkingManager: false, weeklyReportManager: false },
  pendingJoin: null,
  operator: false,
};
const CARD_NUMBER = '1234567890123456';
const INPUT = { cardLoginId: 'deekee01', cardPassword: 'p@ssw0rd!', cardNumber: CARD_NUMBER };
/** 수집기가 받는 값: 카드번호는 끝 4자리뿐 */
const FOR_COLLECTOR = { loginId: 'deekee01', password: 'p@ssw0rd!', cardSuffix: '3456' };
/** 보관함에 들어가는 값 */
const CREDENTIALS = { ...FOR_COLLECTOR, cardNumber: CARD_NUMBER };
const NOW = new Date('2026-12-09T01:00:00.000Z');
const account = (status: WelfareAccountDto['status'], loginFailures = 0): WelfareAccountDto => ({
  status,
  loginFailures,
  verified: null,
  lastFailure: null,
});
const failure = (reason: 'LOGIN_FAILED' | 'CARD_NOT_FOUND' | 'SITE_ERROR' | 'BROWSER_NOT_FOUND'): CollectorVerifyResult => ({
  ok: false,
  reason,
  detail: 'detail',
});

function setup(result: CollectorVerifyResult = { ok: true }) {
  const state = { user: USER as UserDto | null, limited: false, available: true, saved: [] as StoredCredentials[] };
  let release: (value: CollectorVerifyResult) => void = () => undefined;
  const collector = {
    verify: vi.fn(async () => result),
    /** 다음 인증을 손으로 끝낼 수 있게 붙잡아 둔다. */
    hold: () => {
      collector.verify.mockImplementationOnce(() => new Promise<CollectorVerifyResult>((resolve) => (release = resolve)));
      return (value: CollectorVerifyResult) => release(value);
    },
  };
  const vault = {
    available: vi.fn(async () => state.available),
    save: vi.fn(async (_id: string, next: StoredCredentials) => {
      state.saved.push(next);
      return true;
    }),
  };
  const limiter = { isLimited: vi.fn(() => state.limited), recordFailure: vi.fn() };
  const api = {
    reportVerified: vi.fn(async (): Promise<Result<WelfareAccountDto>> => ok(account('verified'))),
    reportFailure: vi.fn(async (): Promise<Result<WelfareAccountDto>> => ok(account('none', 1))),
  };
  const runner = { run: vi.fn(async () => undefined), cancel: vi.fn(), block: vi.fn(), unblock: vi.fn() };
  const onChanged = vi.fn();
  const service = createVerifyService({
    getUser: () => state.user,
    vault,
    limiter,
    collector,
    api,
    runner,
    onChanged,
    now: () => NOW,
  });
  return { service, state, collector, vault, limiter, api, runner, onChanged };
}

describe('createVerifyService', () => {
  beforeEach(() => {
    vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
  });

  it('on success stores the credentials on this PC, tells the server only the masked id and card number, then collects', async () => {
    const { service, state, api, runner, collector, onChanged } = setup();

    expect(await service.start(USER, INPUT)).toEqual(ok({ started: true }));
    await service.settled();

    expect(collector.verify).toHaveBeenCalledWith(FOR_COLLECTOR);
    expect(state.saved).toEqual([
      { ...CREDENTIALS, reported: false },
      { ...CREDENTIALS, reported: true },
    ]);
    expect(api.reportVerified).toHaveBeenCalledWith({ cardLoginIdMasked: 'de******', cardNumber: CARD_NUMBER });
    expect(JSON.stringify(api.reportVerified.mock.calls)).not.toContain(INPUT.cardPassword);
    expect(runner.unblock).toHaveBeenCalledWith('u1');
    expect(runner.run).toHaveBeenCalledTimes(1);
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(service.stateOf('u1')).toEqual({ verifying: false, lastFailure: null });
  });

  it('shows verifying for that user only while the verify runs', async () => {
    const { service, collector } = setup();
    const finish = collector.hold();

    await service.start(USER, INPUT);

    expect(service.stateOf('u1').verifying).toBe(true);
    expect(service.stateOf('u2').verifying).toBe(false);

    finish({ ok: true });
    await service.settled();
    expect(service.stateOf('u1').verifying).toBe(false);
  });

  it('refuses a second verify while one is running', async () => {
    const { service, collector } = setup();
    const finish = collector.hold();
    await service.start(USER, INPUT);

    const second = await service.start(USER, INPUT);

    expect(second).toMatchObject({ ok: false, error: { code: 'WELFARE_VERIFY_IN_PROGRESS' } });
    expect(collector.verify).toHaveBeenCalledTimes(1);
    finish({ ok: true });
    await service.settled();
  });

  it('refuses when the local limiter says so, without touching the card site', async () => {
    const { service, state, collector } = setup();
    state.limited = true;

    expect(await service.start(USER, INPUT)).toMatchObject({ ok: false, error: { code: 'WELFARE_VERIFY_LIMITED' } });
    expect(collector.verify).not.toHaveBeenCalled();
    expect(service.stateOf('u1').verifying).toBe(false);
  });

  it('refuses up front when this PC cannot store credentials safely', async () => {
    const { service, state, collector } = setup();
    state.available = false;

    expect(await service.start(USER, INPUT)).toMatchObject({ ok: false, error: { code: 'INTERNAL' } });
    expect(collector.verify).not.toHaveBeenCalled();
    expect(service.stateOf('u1').verifying).toBe(false);
  });

  it('asks a running collection to stop before it verifies', async () => {
    const { service, runner } = setup();

    await service.start(USER, INPUT);
    await service.settled();

    expect(runner.cancel).toHaveBeenCalledTimes(1);
  });

  it('on a failed login counts it locally, reports it and tells how many tries are left', async () => {
    const { service, limiter, api, state, runner } = setup(failure('LOGIN_FAILED'));

    await service.start(USER, INPUT);
    await service.settled();

    expect(limiter.recordFailure).toHaveBeenCalledWith('u1');
    expect(api.reportFailure).toHaveBeenCalledWith({ reason: 'LOGIN_FAILED', detail: 'detail' });
    expect(state.saved).toEqual([]);
    expect(runner.run).not.toHaveBeenCalled();
    expect(service.stateOf('u1').lastFailure).toEqual({
      reason: 'LOGIN_FAILED',
      message: '아이디 또는 비밀번호가 맞지 않습니다. 2번 더 틀리면 수집이 멈춥니다.',
      at: NOW.toISOString(),
    });
  });

  it('pauses the hourly collection when the failure report comes back blocked', async () => {
    const { service, api, runner } = setup(failure('LOGIN_FAILED'));
    api.reportFailure.mockResolvedValueOnce(ok(account('blocked', 3)));

    await service.start(USER, INPUT);
    await service.settled();

    expect(runner.block).toHaveBeenCalledWith('u1');
  });

  it('still shows the failure when the server cannot be told, without a tries count', async () => {
    const { service, api } = setup(failure('LOGIN_FAILED'));
    api.reportFailure.mockResolvedValueOnce(fail('NETWORK', 'offline'));

    await service.start(USER, INPUT);
    await service.settled();

    expect(service.stateOf('u1').lastFailure?.message).toBe('아이디 또는 비밀번호가 맞지 않습니다.');
  });

  it.each(['CARD_NOT_FOUND', 'SITE_ERROR'] as const)('reports %s and counts it as an attempt', async (reason) => {
    const { service, limiter, api } = setup(failure(reason));

    await service.start(USER, INPUT);
    await service.settled();

    expect(limiter.recordFailure).toHaveBeenCalledTimes(1);
    expect(api.reportFailure).toHaveBeenCalledWith({ reason, detail: 'detail' });
    expect(service.stateOf('u1').lastFailure?.reason).toBe(reason);
  });

  it('does not count a missing browser as a login attempt, but reports it', async () => {
    const { service, limiter, api } = setup(failure('BROWSER_NOT_FOUND'));

    await service.start(USER, INPUT);
    await service.settled();

    expect(limiter.recordFailure).not.toHaveBeenCalled();
    expect(api.reportFailure).toHaveBeenCalledWith({ reason: 'BROWSER_NOT_FOUND', detail: 'detail' });
    expect(service.stateOf('u1').lastFailure?.message).toBe('Chrome이 설치되어 있어야 합니다.');
  });

  it('clears the previous failure when a new verify starts', async () => {
    const { service, collector } = setup(failure('SITE_ERROR'));
    await service.start(USER, INPUT);
    await service.settled();
    const finish = collector.hold();

    await service.start(USER, INPUT);

    expect(service.stateOf('u1').lastFailure).toBeNull();
    finish({ ok: true });
    await service.settled();
  });

  it('keeps an unreported success for the next collection when the server cannot be reached', async () => {
    const { service, api, state, runner } = setup();
    api.reportVerified.mockResolvedValueOnce(fail('NETWORK', 'offline'));

    await service.start(USER, INPUT);
    await service.settled();

    expect(state.saved).toEqual([{ ...CREDENTIALS, reported: false }]);
    expect(runner.run).toHaveBeenCalledTimes(1);
  });

  it('never reports under another session when the user logged out meanwhile', async () => {
    const { service, state, collector, api } = setup();
    const finish = collector.hold();
    await service.start(USER, INPUT);
    state.user = null;

    finish({ ok: true });
    await service.settled();

    expect(api.reportVerified).not.toHaveBeenCalled();
    expect(state.saved).toEqual([{ ...CREDENTIALS, reported: false }]);
  });

  it('recovers when the collector throws, without logging what it threw', async () => {
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    const { service, collector, onChanged } = setup();
    collector.verify.mockRejectedValueOnce(new Error(`boom ${INPUT.cardPassword}`));

    await service.start(USER, INPUT);
    await service.settled();

    expect(service.stateOf('u1')).toMatchObject({ verifying: false, lastFailure: { reason: 'SITE_ERROR' } });
    expect(stderr.mock.calls.flat().join('')).not.toContain(INPUT.cardPassword);
    expect(onChanged).toHaveBeenCalledTimes(1);
  });
});
