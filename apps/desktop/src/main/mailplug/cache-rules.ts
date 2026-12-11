/**
 * 보관해 둔 메일플러그 자료를 언제 다시 받을지. (순수 규칙)
 * 화면에는 보관해 둔 것을 먼저 보여 주고, 낡았으면 뒤에서 새로 받는다.
 */
const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

/** 남은 연차, 내 신청 문서, 이번 달과 앞으로의 달: 자주 바뀐다. */
export const LIVE_TTL_MS = 10 * MINUTE_MS;
/** 지난 달과 구성원 목록: 거의 바뀌지 않는다. */
export const SETTLED_TTL_MS = DAY_MS;
/** 새로 받기에 실패한 뒤 이만큼은 저절로 다시 시도하지 않는다(새로 고침은 바로 한다). */
export const RETRY_COOLDOWN_MS = MINUTE_MS;
/** 보관하는 달의 수. 넘치면 받은 지 오래된 달부터 버린다. */
export const MONTHS_KEPT = 18;

export interface Stamped {
  /** 받은 시각(ms) */
  at: number;
}

const isFresh = (entry: Stamped | null | undefined, ttlMs: number, now: number): boolean =>
  entry !== null && entry !== undefined && now - entry.at < ttlMs && entry.at <= now;

export const liveFresh = (entry: Stamped | null | undefined, now: number): boolean => isFresh(entry, LIVE_TTL_MS, now);
export const settledFresh = (entry: Stamped | null | undefined, now: number): boolean => isFresh(entry, SETTLED_TTL_MS, now);

/** 그 달의 휴가: 지난 달이면 하루, 이번 달부터는 10분 동안 새것으로 친다. */
export const monthFresh = (entry: Stamped | null | undefined, month: string, thisMonth: string, now: number): boolean =>
  isFresh(entry, month < thisMonth ? SETTLED_TTL_MS : LIVE_TTL_MS, now);

/** 실패한 직후에는 저절로 다시 받지 않는다. */
export const canRetry = (failedAt: number | null, now: number): boolean =>
  failedAt === null || now - failedAt >= RETRY_COOLDOWN_MS || failedAt > now;

/** 달을 하나 더 넣고, 너무 많으면 오래전에 받은 달부터 버린다. */
export function keepMonths<T extends Stamped>(months: Readonly<Record<string, T>>, month: string, entry: T): Record<string, T> {
  const merged = Object.entries({ ...months, [month]: entry });
  const kept = merged.sort(([, a], [, b]) => b.at - a.at).slice(0, MONTHS_KEPT);
  return Object.fromEntries(kept);
}
