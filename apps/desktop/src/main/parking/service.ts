import { carNumberTail, type ParkingAccountPush, type ParkingRequestDto, type ParkingStatusDto } from '@deeri/shared';
import type { ParkingAccountView, ParkingApproveInput, ParkingCar, ParkingLocalStatus, ParkingLoginPhase } from '../../common/parking';
import { fail, ok, type Result } from '../../common/result';
import type { LoginWindow, SiteResult } from '../mailplug/site-types';
import { BROWSER_MISSING_MESSAGE, SITE_ERROR_MESSAGE, type ParkingSite } from './site-types';
import type { ParkingStore, StoredParking, StoredParkingAccount } from './store';

export const PARKING_NOT_VERIFIED_MESSAGE = '주차 계정을 먼저 인증해 주세요.';
export const PARKING_EXPIRED_MESSAGE = '아이파킹 로그인이 풀렸습니다. 주차 계정을 다시 인증해 주세요.';
export const PARKING_BUSY_MESSAGE = '아이파킹 로그인 창이 열려 있습니다. 로그인을 마친 뒤 다시 시도해 주세요.';
export const PARKING_LOGIN_UNCONFIRMED_MESSAGE =
  '로그인이 확인되지 않았습니다. 「자동 로그인」을 체크하고 다시 로그인해 주세요.';
export const PARKING_ACTING_MESSAGE = '앞서 누른 승인이나 적용 취소를 처리하고 있습니다. 끝난 뒤 다시 시도해 주세요.';
export const PARKING_REVOKE_CAR_MESSAGE = '할인권을 적용한 차량번호가 남아 있지 않아 취소할 수 없습니다. 아이파킹에서 직접 취소해 주세요.';
export const PARKING_REVOKE_RECORD_FAILED_MESSAGE =
  '할인권은 취소했지만 기록하지 못했습니다. 목록에서 이 신청의 「확인」을 눌러 「취소됨」으로 기록해 주세요.';
export const PARKING_CAR_NUMBER_MESSAGE = '신청한 차량번호의 뒤 4자리와 다른 차량입니다.';
export const PARKING_RECORD_FAILED_MESSAGE =
  '할인권은 적용했지만 승인을 기록하지 못했습니다. 목록에서 이 신청의 「확인」을 눌러 「적용됨」으로 기록해 주세요.';

/** 현황을 스스로 새로 읽는 간격. 그 안에 다시 열면 서버에 올려 둔 것을 그대로 보여 준다. */
export const STATUS_FRESH_MS = 60_000;

interface LoginState {
  phase: ParkingLoginPhase;
  problem: string | null;
  window: LoginWindow | null;
}
const IDLE: LoginState = { phase: 'idle', problem: null, window: null };

/** Deeri 서버에 하는 일. 모두 지금 로그인한 사람(주차 관리자)의 이름으로 간다. */
export interface ParkingRemote {
  status(): Promise<Result<ParkingStatusDto>>;
  push(snapshot: ParkingAccountPush): Promise<Result<ParkingStatusDto>>;
  expire(): Promise<Result<ParkingStatusDto>>;
  /** 아이파킹에 적용하기 전에 '적용 중'으로 표시한다. 대기 중이고 표시가 없는 신청만 된다. */
  claim(id: string): Promise<Result<ParkingRequestDto>>;
  /** 적용되지 않았다: 표시를 지운다. */
  release(id: string): Promise<Result<ParkingRequestDto>>;
  approve(id: string, appliedCarNumber: string): Promise<Result<ParkingRequestDto>>;
  /** 아이파킹에서 취소하기 전에 승인된 신청을 '취소 중'으로 표시한다. */
  revokeClaim(id: string): Promise<Result<ParkingRequestDto>>;
  revokeRelease(id: string): Promise<Result<ParkingRequestDto>>;
  /** '취소 중'인 신청을 취소됨으로 남긴다. */
  revoke(id: string): Promise<Result<ParkingRequestDto>>;
}

export interface ParkingServiceOptions {
  site: ParkingSite;
  store: ParkingStore;
  remote: ParkingRemote;
  /** 계정 상태나 신청이 바뀌었다: 두 창에 parking:changed를 알린다. */
  onChanged: () => void;
  now?: () => Date;
}

export interface ParkingService {
  account(userId: string): Promise<ParkingAccountView>;
  /** 이 PC의 로그인 상태. 아이파킹에 묻지 않고 적어 둔 것만 본다. */
  localStatus(userId: string): Promise<ParkingLocalStatus>;
  /** 로그인 창을 띄운다. 창이 닫히면 로그인을 확인하고 parking:changed로 알린다. */
  login(userId: string): Promise<Result<ParkingAccountView>>;
  /** 「로그인 완료」: 로그인 창을 닫게 하고 확인 중으로 넘어간다. 창이 닫히면 로그인을 확인한다. */
  finishLogin(userId: string): Promise<ParkingAccountView>;
  cancelLogin(userId: string): Promise<ParkingAccountView>;
  /** 아이파킹에서 현황을 새로 읽어 서버에 올린다. force가 아니면 방금 읽은 것은 다시 읽지 않는다. */
  syncStatus(userId: string, force: boolean): Promise<Result<ParkingStatusDto>>;
  /** 뒤 4자리가 같고 할인권을 적용할 수 있는 입차 차량만 돌려준다. */
  cars(userId: string, tail: string): Promise<Result<readonly ParkingCar[]>>;
  /** 아이파킹에 할인권과 메모를 적용하고 서버에 승인을 남긴다. */
  approve(userId: string, input: ParkingApproveInput): Promise<Result<ParkingRequestDto>>;
  /** 승인된 신청의 할인권을 아이파킹에서 취소하고 서버에 취소됨으로 남긴다. */
  revoke(userId: string, id: string): Promise<Result<ParkingRequestDto>>;
  /**
   * 주차 관리자가 아니게 됐거나 탈퇴했다: 이 PC의 로그인과 기록을 지운다.
   * 주차 관리자가 스스로 인증을 해제하는 길은 없다(복후비 관리자와 같다): 역할을 넘겨야 풀린다.
   */
  forget(userId: string): Promise<void>;
  /** 앱을 끌 때: 돌던 브라우저를 닫는다. */
  dispose(): Promise<void>;
}

const statusOf = (account: StoredParkingAccount | null): ParkingLocalStatus =>
  account === null ? 'none' : account.expired ? 'expired' : 'verified';

const toView = (stored: StoredParking, login: LoginState): ParkingAccountView => ({
  status: statusOf(stored.account),
  phase: login.phase,
  problem: login.problem,
  verified: stored.account && {
    store: stored.account.store,
    parkingLot: stored.account.parkingLot,
    verifiedAt: stored.account.verifiedAt,
    checkedAt: stored.account.checkedAt,
  },
});

/**
 * 주차 관리자의 PC에서 하는 일. 아이파킹 로그인은 전용 브라우저 프로필에 있고,
 * 여기서 읽은 할인권 현황과 로그인 상태(인증됨/풀림/해제)를 Deeri 서버에 올려 팀원이 보게 한다.
 */
export function createParkingService({ site, store, remote, onChanged, now = () => new Date() }: ParkingServiceOptions): ParkingService {
  const logins = new Map<string, LoginState>();
  /** 로그인 시도의 차례. 취소하거나 해제하면 올라가, 앞선 시도가 뒤늦게 상태를 덮어쓰지 못한다. */
  const turns = new Map<string, number>();
  /** 현황을 마지막으로 서버에 올린 시각 */
  const synced = new Map<string, number>();
  /** 승인을 처리하고 있는 사용자: 한 번에 하나만 한다. */
  const acting = new Set<string>();
  let writes: Promise<unknown> = Promise.resolve();

  const nextTurn = (userId: string): number => {
    const turn = (turns.get(userId) ?? 0) + 1;
    turns.set(userId, turn);
    return turn;
  };
  const loginOf = (userId: string): LoginState => logins.get(userId) ?? IDLE;
  const iso = (): string => now().toISOString();

  /** 보관함을 고쳐 쓴다. 겹쳐 들어온 변경이 서로를 덮지 않게 한 줄로 세운다. */
  const update = (userId: string, change: (stored: StoredParking) => StoredParking): Promise<boolean> => {
    const run = writes.then(async () => store.save(userId, change(await store.load(userId))));
    writes = run.catch(() => undefined);
    return run;
  };

  const account = async (userId: string): Promise<ParkingAccountView> => toView(await store.load(userId), loginOf(userId));

  /** 아이파킹 로그인이 풀렸다: 이 PC와 서버에 표시해 팀의 주차 메뉴를 잠근다. */
  const expire = async (userId: string): Promise<Result<never>> => {
    // 그사이 해제한 사람의 기록을 다시 만들지 않는다.
    if ((await store.load(userId)).account) {
      await update(userId, (stored) => (stored.account ? { ...stored, account: { ...stored.account, expired: true } } : stored));
    }
    await remote.expire();
    onChanged();
    return fail('PARKING_EXPIRED', PARKING_EXPIRED_MESSAGE);
  };

  /** 이 PC에서 아이파킹을 쓸 수 있는 상태인지 본다. */
  const ready = async (userId: string): Promise<Result<null>> => {
    if (loginOf(userId).phase !== 'idle') return fail('PARKING_BUSY', PARKING_BUSY_MESSAGE);
    const stored = await store.load(userId);
    if (!stored.account) return fail('PARKING_NOT_VERIFIED', PARKING_NOT_VERIFIED_MESSAGE);
    return stored.account.expired ? fail('PARKING_EXPIRED', PARKING_EXPIRED_MESSAGE) : ok(null);
  };

  /** 읽은 현황을 이 PC에 적고 서버에 올린다. loggedIn이면 방금 로그인한 것이다. */
  const keep = async (userId: string, snapshot: ParkingAccountPush, loggedIn: boolean): Promise<Result<ParkingStatusDto>> => {
    const at = iso();
    await update(userId, (stored) => ({
      ...stored,
      account: {
        store: snapshot.store,
        parkingLot: snapshot.parkingLot,
        verifiedAt: stored.account && !loggedIn ? stored.account.verifiedAt : at,
        checkedAt: at,
        expired: false,
      },
    }));
    const pushed = await remote.push(snapshot);
    if (pushed.ok) synced.set(userId, now().getTime());
    return pushed;
  };

  const settle = async <T>(userId: string, result: SiteResult<T>): Promise<Result<T>> => {
    if (result.kind === 'logged-out') return expire(userId);
    return result.kind === 'failed' ? fail('PARKING_FAILED', result.message) : ok(result.data);
  };

  /** 로그인 창이 닫혔다: 보이지 않는 브라우저로 홈을 다시 열어, 로그인이 남았는지(「자동 로그인」) 확인한다. */
  const confirmLogin = async (userId: string, turn: number): Promise<void> => {
    const current = (): boolean => turns.get(userId) === turn;
    if (!current()) return;
    logins.set(userId, { phase: 'checking', problem: null, window: null });
    onChanged();
    let problem: string | null = SITE_ERROR_MESSAGE;
    try {
      const result = await site.status(userId);
      if (!current()) return;
      if (result.kind === 'ok') {
        const pushed = await keep(userId, result.data, true);
        problem = pushed.ok ? null : pushed.error.message;
      } else {
        problem = result.kind === 'failed' ? result.message : PARKING_LOGIN_UNCONFIRMED_MESSAGE;
      }
    } finally {
      // 확인하다 오류가 나도 "확인 중"에 멈춰 있지 않는다.
      if (current()) {
        logins.set(userId, { phase: 'idle', problem, window: null });
        onChanged();
      }
    }
  };

  /**
   * 승인: 서버에 '적용 중'으로 먼저 표시하고(그동안 취소·반려·다른 PC의 적용이 막힌다) 아이파킹에 적용한 뒤 승인으로 남긴다.
   * 적용되지 않은 것이 확실하면 표시를 지운다. 적용됐을 수도 있으면 표시를 남긴다: 다시 적용하지 않고 사람이 확인한다.
   */
  const applyAndRecord = async (userId: string, { id, carNumber }: ParkingApproveInput): Promise<Result<ParkingRequestDto>> => {
    const state = await ready(userId);
    if (!state.ok) return state;
    const claimed = await remote.claim(id);
    if (!claimed.ok) {
      onChanged();
      return claimed;
    }
    /** 적용되지 않은 것이 확실하다: 표시를 지운다. 지우지 못하면 '적용 확인 필요'로 남아 관리자가 직접 되돌린다. */
    const release = async (failure: Result<never>): Promise<Result<never>> => {
      await remote.release(id);
      onChanged();
      return failure;
    };
    const tail = carNumberTail(claimed.data.carNumber);
    if (tail === null || carNumberTail(carNumber) !== tail) return release(fail('VALIDATION', PARKING_CAR_NUMBER_MESSAGE));
    const { couponKey, couponName, count, memo } = claimed.data;
    // 로그인이 풀렸거나 실패로 돌아온 것은 확인을 누르기 전이다.
    const outcome = await settle(userId, await site.apply(userId, { tail, carNumber, couponKey, couponName, count, memo }));
    if (!outcome.ok) return release(outcome);
    if (!outcome.data.applied) {
      const failure = fail('PARKING_FAILED', outcome.data.message);
      if (!outcome.data.unsure) return release(failure);
      onChanged();
      return failure;
    }
    const approved = await remote.approve(id, carNumber);
    onChanged();
    // 잔여 수량이 달라졌다: 현황을 새로 올린다. 실패해도 승인은 끝난 것이다.
    void syncStatus(userId, true).catch(() => undefined);
    return approved.ok ? approved : fail(approved.error.code, PARKING_RECORD_FAILED_MESSAGE);
  };

  /** 적용 취소: 승인과 같은 순서다. '취소 중'으로 표시하고, 아이파킹에서 취소한 뒤, 취소됨으로 남긴다. */
  const cancelAndRecord = async (userId: string, id: string): Promise<Result<ParkingRequestDto>> => {
    const state = await ready(userId);
    if (!state.ok) return state;
    const claimed = await remote.revokeClaim(id);
    if (!claimed.ok) {
      onChanged();
      return claimed;
    }
    const release = async (failure: Result<never>): Promise<Result<never>> => {
      await remote.revokeRelease(id);
      onChanged();
      return failure;
    };
    const { appliedCarNumber, couponName, count } = claimed.data;
    const tail = appliedCarNumber === null ? null : carNumberTail(appliedCarNumber);
    if (appliedCarNumber === null || tail === null) return release(fail('VALIDATION', PARKING_REVOKE_CAR_MESSAGE));
    const outcome = await settle(userId, await site.cancel(userId, { tail, carNumber: appliedCarNumber, couponName, count }));
    if (!outcome.ok) return release(outcome);
    if (!outcome.data.applied) {
      const failure = fail('PARKING_FAILED', outcome.data.message);
      if (!outcome.data.unsure) return release(failure);
      onChanged();
      return failure;
    }
    const revoked = await remote.revoke(id);
    onChanged();
    void syncStatus(userId, true).catch(() => undefined);
    return revoked.ok ? revoked : fail(revoked.error.code, PARKING_REVOKE_RECORD_FAILED_MESSAGE);
  };

  /** 아이파킹을 건드리는 일(승인, 적용 취소)은 한 번에 하나만 한다. */
  const exclusively = async <T>(userId: string, job: () => Promise<Result<T>>): Promise<Result<T>> => {
    if (acting.has(userId)) return fail('PARKING_FAILED', PARKING_ACTING_MESSAGE);
    acting.add(userId);
    try {
      return await job();
    } finally {
      acting.delete(userId);
    }
  };

  async function syncStatus(userId: string, force: boolean): Promise<Result<ParkingStatusDto>> {
    const state = await ready(userId);
    if (!state.ok) return state;
    const last = synced.get(userId);
    if (!force && last !== undefined && now().getTime() - last < STATUS_FRESH_MS) return remote.status();
    const read = await settle(userId, await site.status(userId));
    if (!read.ok) return read;
    const pushed = await keep(userId, read.data, false);
    onChanged();
    return pushed;
  }

  return {
    account,
    localStatus: async (userId) => statusOf((await store.load(userId)).account),
    async login(userId) {
      if (loginOf(userId).phase !== 'idle') return ok(await account(userId));
      // 창을 띄우는 사이 또 누르지 못하게 먼저 표시한다.
      const turn = nextTurn(userId);
      logins.set(userId, { phase: 'browser', problem: null, window: null });
      const window = await site.openLogin(userId).catch(() => null);
      // 창을 띄우는 사이 취소했거나 해제했다: 뒤늦게 뜬 창은 닫는다.
      if (turns.get(userId) !== turn) {
        window?.cancel();
        return ok(await account(userId));
      }
      if (!window) {
        logins.set(userId, { ...IDLE, problem: BROWSER_MISSING_MESSAGE });
        return fail('PARKING_FAILED', BROWSER_MISSING_MESSAGE);
      }
      logins.set(userId, { phase: 'browser', problem: null, window });
      void window.closed.then(() => confirmLogin(userId, turn)).catch(() => undefined);
      onChanged();
      return ok(await account(userId));
    },
    async finishLogin(userId) {
      const state = loginOf(userId);
      // 창이 떠 있을 때만 받는다(띄우는 중이거나 이미 확인 중이면 그대로 둔다).
      if (state.phase !== 'browser' || !state.window) return account(userId);
      // 창은 조금 뒤에 닫힌다. 그동안 다시 누르지 못하게 먼저 확인 중으로 바꾼다.
      logins.set(userId, { ...state, phase: 'checking' });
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
    syncStatus,
    async cars(userId, tail) {
      const state = await ready(userId);
      if (!state.ok) return state;
      const found = await settle(userId, await site.cars(userId, tail));
      // 승인할 수 있는 차만 보여 준다: 아이파킹이 고르지 못하게 한 차와, 덧붙여 준 뒤 4자리가 다른 차는 뺀다.
      return found.ok ? ok(found.data.filter((car) => car.selectable && carNumberTail(car.carNumber) === tail)) : found;
    },
    approve: (userId, input) => exclusively(userId, () => applyAndRecord(userId, input)),
    revoke: (userId, id) => exclusively(userId, () => cancelAndRecord(userId, id)),
    async forget(userId) {
      loginOf(userId).window?.cancel();
      nextTurn(userId);
      logins.delete(userId);
      synced.delete(userId);
      await site.forget(userId);
      await writes;
      store.remove(userId);
    },
    dispose: () => site.close(),
  };
}
