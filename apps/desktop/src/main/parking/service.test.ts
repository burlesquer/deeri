import type { ParkingAccountPush, ParkingRequestDto, ParkingStatusDto } from '@deeri/shared';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { fail, ok, type Result } from '../../common/result';
import { fakeFs, fakeSafeStorage } from '../asana/test-fakes';
import { LOGGED_OUT, siteFailed, siteOk, type LoginWindow } from '../mailplug/site-types';
import {
  createParkingService,
  PARKING_LOGIN_UNCONFIRMED_MESSAGE,
  PARKING_RECORD_FAILED_MESSAGE,
  PARKING_REVOKE_RECORD_FAILED_MESSAGE,
  type ParkingRemote,
} from './service';
import type { ParkingSite } from './site-types';
import { createParkingStore } from './store';

const USER = 'u1';
const SNAPSHOT: ParkingAccountPush = {
  store: '디리 본사',
  parkingLot: '디리타워',
  coupons: [{ key: 'K1', name: '1시간권', remaining: 5, usedToday: 1 }],
};
const STATUS: ParkingStatusDto = { account: 'verified', managerNickname: '디키', ...SNAPSHOT, fetchedAt: '2026-12-10T01:00:00.000Z' };
const REQUEST: ParkingRequestDto = {
  id: 'r1',
  requester: { id: 'u2', nickname: '루피', name: null },
  carNumber: '12가3456',
  couponKey: 'K1',
  couponName: '1시간권',
  count: 2,
  department: 'ABC',
  userName: '박성준',
  company: '',
  reason: '',
  memo: 'ABC / 박성준',
  state: 'pending',
  applying: false,
  revoking: false,
  revokedAt: null,
  revokedBy: null,
  rejectReason: null,
  appliedCarNumber: null,
  createdAt: '2026-12-10T00:00:00.000Z',
  decidedAt: null,
  decidedBy: null,
  seen: true,
};

const APPROVED: ParkingRequestDto = { ...REQUEST, state: 'approved', appliedCarNumber: '12가3456', revoking: true };

function loginWindow(): LoginWindow & { close(): void; cancelled: boolean; finished: number } {
  let release: () => void = () => undefined;
  const window = {
    closed: new Promise<void>((resolve) => {
      release = resolve;
    }),
    cancelled: false,
    cancel() {
      window.cancelled = true;
    },
    finished: 0,
    finish() {
      window.finished += 1;
    },
    close: () => release(),
  };
  return window;
}

function setup() {
  const window = loginWindow();
  const site = {
    status: vi.fn<ParkingSite['status']>(async () => siteOk(SNAPSHOT)),
    cars: vi.fn<ParkingSite['cars']>(async () => siteOk([])),
    apply: vi.fn<ParkingSite['apply']>(async () => siteOk({ applied: true })),
    cancel: vi.fn<ParkingSite['cancel']>(async () => siteOk({ applied: true })),
    openLogin: vi.fn<ParkingSite['openLogin']>(async () => window),
    forget: vi.fn<ParkingSite['forget']>(async () => true),
    close: vi.fn<ParkingSite['close']>(async () => undefined),
  };
  const remote = {
    status: vi.fn<ParkingRemote['status']>(async () => ok(STATUS)),
    push: vi.fn<ParkingRemote['push']>(async () => ok(STATUS)),
    expire: vi.fn<ParkingRemote['expire']>(async () => ok({ ...STATUS, account: 'expired' })),
    claim: vi.fn<ParkingRemote['claim']>(async (): Promise<Result<ParkingRequestDto>> => ok({ ...REQUEST, applying: true })),
    release: vi.fn<ParkingRemote['release']>(async () => ok(REQUEST)),
    revokeClaim: vi.fn<ParkingRemote['revokeClaim']>(async (): Promise<Result<ParkingRequestDto>> => ok(APPROVED)),
    revokeRelease: vi.fn<ParkingRemote['revokeRelease']>(async () => ok(APPROVED)),
    revoke: vi.fn<ParkingRemote['revoke']>(async (): Promise<Result<ParkingRequestDto>> => ok({ ...APPROVED, state: 'revoked', revoking: false })),
    approve: vi.fn<ParkingRemote['approve']>(async (): Promise<Result<ParkingRequestDto>> => ok({ ...REQUEST, state: 'approved' })),
  };
  const onChanged = vi.fn();
  let clock = Date.parse('2026-12-10T01:00:00.000Z');
  const store = createParkingStore({ safeStorage: fakeSafeStorage(), fs: fakeFs().fs, dir: '/userData/parking' });
  const service = createParkingService({ site, store, remote, onChanged, now: () => new Date(clock) });
  const tick = (ms: number): void => {
    clock += ms;
  };
  /** 로그인 창을 닫고 확인이 끝날 때까지 기다린다. */
  const signIn = async (): Promise<void> => {
    await service.login(USER);
    window.close();
    await vi.waitFor(async () => expect((await service.account(USER)).phase).toBe('idle'));
  };
  return { service, site, remote, store, onChanged, window, tick, signIn };
}

beforeEach(() => {
  vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
});

describe('login', () => {
  test('is verified only after the closed window still shows a signed-in home', async () => {
    const { service, remote, window } = setup();

    expect((await service.login(USER)).ok && (await service.account(USER)).phase).toBe('browser');
    expect(await service.localStatus(USER)).toBe('none');
    window.close();
    await vi.waitFor(async () => expect(await service.localStatus(USER)).toBe('verified'));

    expect(remote.push).toHaveBeenCalledWith(SNAPSHOT);
    expect((await service.account(USER)).verified).toMatchObject({ store: '디리 본사', parkingLot: '디리타워' });
  });

  test('stays unverified and says why when 자동 로그인 was not checked', async () => {
    const { service, site, remote, signIn } = setup();
    site.status.mockResolvedValue(LOGGED_OUT);

    await signIn();

    expect(await service.account(USER)).toMatchObject({ status: 'none', problem: PARKING_LOGIN_UNCONFIRMED_MESSAGE });
    expect(remote.push).not.toHaveBeenCalled();
  });

  test('reports a missing browser', async () => {
    const { service, site } = setup();
    site.openLogin.mockResolvedValue(null);

    expect((await service.login(USER)).ok).toBe(false);
    expect((await service.account(USER)).phase).toBe('idle');
  });

  test('finishing asks the window to close once, shows checking at once and confirms when it has closed', async () => {
    const { service, site, window } = setup();
    expect((await service.finishLogin(USER)).phase).toBe('idle');
    await service.login(USER);

    expect((await service.finishLogin(USER)).phase).toBe('checking');
    await service.finishLogin(USER);

    expect(window.finished).toBe(1);
    expect(site.status).not.toHaveBeenCalled();

    window.close();
    await vi.waitFor(async () => expect((await service.account(USER)).phase).toBe('idle'));
    expect(site.status).toHaveBeenCalledTimes(1);
  });

  test('cancelling closes the window and ignores its late result', async () => {
    const { service, site, window } = setup();
    await service.login(USER);

    expect((await service.cancelLogin(USER)).phase).toBe('idle');
    window.close();
    await Promise.resolve();

    expect(window.cancelled).toBe(true);
    expect(site.status).not.toHaveBeenCalled();
    expect(await service.localStatus(USER)).toBe('none');
  });
});

describe('status and cars', () => {
  test('refuses before the account is verified and while the login window is open', async () => {
    const { service } = setup();
    expect(await service.syncStatus(USER, true)).toMatchObject({ ok: false, error: { code: 'PARKING_NOT_VERIFIED' } });
    await service.login(USER);
    expect(await service.cars(USER, '3456')).toMatchObject({ ok: false, error: { code: 'PARKING_BUSY' } });
  });

  test('re-reads iparking only when asked or after the fresh window', async () => {
    const { service, site, remote, signIn, tick } = setup();
    await signIn();
    site.status.mockClear();

    await service.syncStatus(USER, false);
    expect(site.status).not.toHaveBeenCalled();
    expect(remote.status).toHaveBeenCalledTimes(1);

    await service.syncStatus(USER, true);
    tick(61_000);
    await service.syncStatus(USER, false);
    expect(site.status).toHaveBeenCalledTimes(2);
  });

  test('marks the account expired here and on the server when iparking logged us out', async () => {
    const { service, site, remote, signIn } = setup();
    await signIn();
    site.cars.mockResolvedValue(LOGGED_OUT);

    expect(await service.cars(USER, '3456')).toMatchObject({ ok: false, error: { code: 'PARKING_EXPIRED' } });
    expect(await service.localStatus(USER)).toBe('expired');
    expect(remote.expire).toHaveBeenCalledTimes(1);
    expect(await service.syncStatus(USER, true)).toMatchObject({ ok: false, error: { code: 'PARKING_EXPIRED' } });
  });

  test('lists only cars that can be approved: selectable and with the same last four digits', async () => {
    const { service, site, signIn } = setup();
    await signIn();
    const car = (carNumber: string, selectable: boolean) => ({ carNumber, exact: true, enteredAt: '', selectable });
    site.cars.mockResolvedValue(siteOk([car('12가3456', true), car('98나3456', false), car('45다3457', true)]));

    expect(await service.cars(USER, '3456')).toEqual({ ok: true, data: [car('12가3456', true)] });
  });

  test('passes a site failure through without expiring', async () => {
    const { service, site, signIn } = setup();
    await signIn();
    site.cars.mockResolvedValue(siteFailed('느립니다'));

    expect(await service.cars(USER, '3456')).toMatchObject({ ok: false, error: { code: 'PARKING_FAILED', message: '느립니다' } });
    expect(await service.localStatus(USER)).toBe('verified');
  });
});

describe('approve', () => {
  const INPUT = { id: 'r1', carNumber: '12가3456' };

  test('claims the request, applies the coupon with the memo from the server, then records the approval', async () => {
    const { service, site, remote, signIn } = setup();
    await signIn();

    const result = await service.approve(USER, INPUT);

    expect(result).toMatchObject({ ok: true, data: { state: 'approved' } });
    expect(remote.claim.mock.invocationCallOrder[0]).toBeLessThan(site.apply.mock.invocationCallOrder[0] ?? 0);
    expect(site.apply).toHaveBeenCalledWith(USER, {
      tail: '3456',
      carNumber: '12가3456',
      couponKey: 'K1',
      couponName: '1시간권',
      count: 2,
      memo: 'ABC / 박성준',
    });
    expect(remote.approve).toHaveBeenCalledWith('r1', '12가3456');
    expect(remote.release).not.toHaveBeenCalled();
  });

  test.each(['PARKING_REQUEST_APPLYING', 'PARKING_REQUEST_CLOSED', 'PARKING_REQUEST_NOT_FOUND'] as const)(
    'never touches iparking when the claim is refused (%s)',
    async (code) => {
      const { service, site, remote, signIn } = setup();
      await signIn();
      remote.claim.mockResolvedValue(fail(code, '거절'));

      expect(await service.approve(USER, INPUT)).toMatchObject({ ok: false, error: { code } });
      expect(site.apply).not.toHaveBeenCalled();
      expect(remote.release).not.toHaveBeenCalled();
    },
  );

  test('does not claim before the account is verified', async () => {
    const { service, remote } = setup();

    expect((await service.approve(USER, INPUT)).ok).toBe(false);
    expect(remote.claim).not.toHaveBeenCalled();
  });

  test('releases the claim without applying when the car does not match the request', async () => {
    const { service, site, remote, signIn } = setup();
    await signIn();

    expect((await service.approve(USER, { id: 'r1', carNumber: '12가9999' })).ok).toBe(false);
    expect(site.apply).not.toHaveBeenCalled();
    expect(remote.release).toHaveBeenCalledWith('r1');
  });

  test('releases the claim when iparking definitely refused', async () => {
    const { service, site, remote, signIn } = setup();
    await signIn();
    site.apply.mockResolvedValue(siteOk({ applied: false, unsure: false, message: '잔여 수량이 없습니다' }));

    expect(await service.approve(USER, INPUT)).toMatchObject({ ok: false, error: { message: '잔여 수량이 없습니다' } });
    expect(remote.approve).not.toHaveBeenCalled();
    expect(remote.release).toHaveBeenCalledWith('r1');
  });

  test('releases the claim when the site failed or was logged out before confirming', async () => {
    const { service, site, remote, signIn } = setup();
    await signIn();
    site.apply.mockResolvedValueOnce(siteFailed('느립니다')).mockResolvedValueOnce(LOGGED_OUT);

    expect(await service.approve(USER, INPUT)).toMatchObject({ ok: false, error: { code: 'PARKING_FAILED' } });
    expect(await service.approve(USER, INPUT)).toMatchObject({ ok: false, error: { code: 'PARKING_EXPIRED' } });
    expect(remote.release).toHaveBeenCalledTimes(2);
    expect(remote.approve).not.toHaveBeenCalled();
  });

  test('keeps the claim when the outcome is unsure, so nothing can apply a second time', async () => {
    const { service, site, remote, signIn } = setup();
    await signIn();
    site.apply.mockResolvedValue(siteOk({ applied: false, unsure: true, message: '확인 필요' }));

    expect(await service.approve(USER, INPUT)).toMatchObject({ ok: false, error: { message: '확인 필요' } });
    expect(remote.release).not.toHaveBeenCalled();
    expect(remote.approve).not.toHaveBeenCalled();

    // 서버가 이미 적용 중이라고 답하므로 다시 눌러도 아이파킹에 가지 않는다.
    remote.claim.mockResolvedValue(fail('PARKING_REQUEST_APPLYING', '적용 중'));
    await service.approve(USER, INPUT);
    expect(site.apply).toHaveBeenCalledTimes(1);
  });

  test('keeps the claim when the coupon was applied but the record failed', async () => {
    const { service, remote, signIn } = setup();
    await signIn();
    remote.approve.mockResolvedValueOnce(fail('NETWORK', '연결 실패'));

    expect(await service.approve(USER, INPUT)).toMatchObject({
      ok: false,
      error: { code: 'NETWORK', message: PARKING_RECORD_FAILED_MESSAGE },
    });
    expect(remote.release).not.toHaveBeenCalled();
  });

  test('handles one approval at a time', async () => {
    const { service, site, signIn } = setup();
    await signIn();
    let release: () => void = () => undefined;
    site.apply.mockImplementation(
      () => new Promise((resolve) => {
        release = () => resolve(siteOk({ applied: true }));
      }),
    );

    const first = service.approve(USER, INPUT);
    await vi.waitFor(() => expect(site.apply).toHaveBeenCalled());
    expect((await service.approve(USER, INPUT)).ok).toBe(false);
    release();

    expect((await first).ok).toBe(true);
    expect(site.apply).toHaveBeenCalledTimes(1);
  });
});

describe('revoke', () => {
  test('marks the request, cancels the applied coupons on the applied car, then records it', async () => {
    const { service, site, remote, signIn } = setup();
    await signIn();

    expect(await service.revoke(USER, 'r1')).toMatchObject({ ok: true, data: { state: 'revoked' } });
    expect(remote.revokeClaim.mock.invocationCallOrder[0]).toBeLessThan(site.cancel.mock.invocationCallOrder[0] ?? 0);
    expect(site.cancel).toHaveBeenCalledWith(USER, { tail: '3456', carNumber: '12가3456', couponName: '1시간권', count: 2 });
    expect(remote.revoke).toHaveBeenCalledWith('r1');
    expect(remote.revokeRelease).not.toHaveBeenCalled();
  });

  test('never touches iparking when the mark is refused', async () => {
    const { service, site, remote, signIn } = setup();
    await signIn();
    remote.revokeClaim.mockResolvedValue(fail('PARKING_REQUEST_APPLYING', '취소 중'));

    expect((await service.revoke(USER, 'r1')).ok).toBe(false);
    expect(site.cancel).not.toHaveBeenCalled();
  });

  test('clears the mark when iparking definitely did not cancel', async () => {
    const { service, site, remote, signIn } = setup();
    await signIn();
    site.cancel.mockResolvedValue(siteOk({ applied: false, unsure: false, message: '적용중' }));

    expect(await service.revoke(USER, 'r1')).toMatchObject({ ok: false, error: { message: '적용중' } });
    expect(remote.revokeRelease).toHaveBeenCalledWith('r1');
    expect(remote.revoke).not.toHaveBeenCalled();
  });

  test('keeps the mark when the outcome is unsure or the record failed', async () => {
    const { service, site, remote, signIn } = setup();
    await signIn();
    site.cancel.mockResolvedValueOnce(siteOk({ applied: false, unsure: true, message: '확인 필요' }));
    remote.revoke.mockResolvedValueOnce(fail('NETWORK', '연결 실패'));

    expect((await service.revoke(USER, 'r1')).ok).toBe(false);
    expect(await service.revoke(USER, 'r1')).toMatchObject({ ok: false, error: { message: PARKING_REVOKE_RECORD_FAILED_MESSAGE } });
    expect(remote.revokeRelease).not.toHaveBeenCalled();
  });

  test('clears the mark without touching iparking when the applied car number is missing', async () => {
    const { service, site, remote, signIn } = setup();
    await signIn();
    remote.revokeClaim.mockResolvedValue(ok({ ...APPROVED, appliedCarNumber: null }));

    expect((await service.revoke(USER, 'r1')).ok).toBe(false);
    expect(site.cancel).not.toHaveBeenCalled();
    expect(remote.revokeRelease).toHaveBeenCalledWith('r1');
  });
});

describe('forget', () => {
  test('wipes the browser profile and the local record', async () => {
    const { service, site, signIn } = setup();
    await signIn();

    await service.forget(USER);

    expect(site.forget).toHaveBeenCalledWith(USER);
    expect(await service.localStatus(USER)).toBe('none');
  });
});
