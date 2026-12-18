import type { Clock } from '../../lib/clock.js';
import type { WelfareAccountRecord } from './accountRepository.js';
import type { WelfareCaptureRepository } from './captureRepository.js';
import type { WelfareCollectRepository } from './collectRepository.js';
import { addMonths, currentMonth, minAllowedMonth, monthOf, monthsBetween, today } from './dates.js';
import type { WelfareSettingsRepository } from './settingsRepository.js';

/**
 * 인증하기 전의 옛 내역 채우기. 조회할 수 있는 가장 이른 달(작년 1월)까지만 채운다.
 *
 * 쓰는 사람은 눈치채지 못해야 한다: 이번 달 수집과 지난달 캡처가 먼저이고, 신규 알림을 보내지 않고,
 * 우리카드가 옛 달을 보여 주지 않아도 오류로 띄우지 않고, 지금 잔액을 바꾸지 않는다.
 */
export interface WelfareBackfill {
  /** 캡처를 받을 지난달. 이미 있거나, 그 카드를 인증하기 전의 달이면 null */
  captureMonth(account: WelfareAccountRecord): string | null;
  /** 아직 채우지 못한 옛 달 전부, 할 순서대로. 최근 달부터이고 한 번 실패한 달은 맨 뒤다. */
  pendingMonths(account: WelfareAccountRecord): string[];
  /** PC가 계획을 받아 갔다: 새 실행이 시작됐다. */
  runStarted(userId: string): void;
  /**
   * 방금 알려 온 사이트 오류가 옛 달을 채우다 난 것이면 그 달에 적어 두고 true.
   * 예전 앱은 어느 달인지(failedMonth) 알려 주지 않으므로 짐작한다.
   * 한 번 실패한 달은 맨 뒤로 미루고, 두 번 실패하면 더 시도하지 않는다.
   */
  absorbFailure(account: WelfareAccountRecord, failedMonth?: string): boolean;
}

/** 예전 앱은 한 번에 세 달까지만 수집한다. 이번 달을 뺀 나머지 두 자리를 쓴다. */
export const LEGACY_MONTHS_PER_RUN = 2;
/**
 * 예전 앱은 실패한 달을 알려 주지 않는다. 한 실행에서는 이번 달을 먼저 올리므로, 이번 실행에서 이번 달을 이미 올렸고
 * 마지막으로 올린 지 이 시간 안에 난 실패는 그다음에 하던 옛 달의 것이다(작업 하나의 한도는 4분이다).
 */
export const SAME_RUN_MS = 10 * 60 * 1000;

interface Deps {
  captures: Pick<WelfareCaptureRepository, 'find'>;
  collects: Pick<WelfareCollectRepository, 'state' | 'month' | 'months' | 'saveMonth'>;
  settings: Pick<WelfareSettingsRepository, 'prevBalances'>;
  clock: Clock;
}

export function createWelfareBackfill({ captures, collects, settings, clock }: Deps): WelfareBackfill {
  /** 사람별로 마지막 실행이 시작된 때. 서버를 다시 켜면 잊는데, 그때는 실패를 숨기지 않고 보여 준다. */
  const runStartedAt = new Map<string, number>();

  const captureMonth = (account: WelfareAccountRecord): string | null => {
    const now = clock();
    const previous = addMonths(currentMonth(now), -1);
    if (previous < minAllowedMonth(now)) return null;
    if (previous < monthOf(today(account.firstVerifiedAt))) return null;
    return captures.find(account.userId, previous) ? null : previous;
  };

  const pendingMonths = (account: WelfareAccountRecord): string[] => {
    // 앱은 내역을 모두 가져온 뒤에 캡처한다. 옛 달이 실패해 캡처까지 막히지 않게 캡처부터 끝낸다.
    if (captureMonth(account) !== null) return [];
    const now = clock();
    const thisMonth = currentMonth(now);
    // 전월 잔액을 처음 기입한 달부터는 사용금액이 잔액에 들어간다. 뒤늦게 채우면 보던 잔액이 바뀌므로 그 앞만 채운다.
    const before = settings.prevBalances(account.userId)[0]?.month ?? thisMonth;
    const states = collects.months(account.userId);
    const waiting = monthsBetween(minAllowedMonth(now), addMonths(before, -1))
      .filter((month) => month < thisMonth && (states.get(month)?.collectedAt ?? null) === null)
      .reverse();
    const untried = waiting.filter((month) => !states.has(month));
    const failedOnce = waiting.filter((month) => states.has(month));
    return [...untried, ...failedOnce];
  };

  /** 이번 실행에서 이번 달을 올린 뒤에 난 실패인지 */
  const followsThisMonth = (userId: string): boolean => {
    const now = clock();
    const { lastCollectedAt } = collects.state(userId);
    if (lastCollectedAt === null || now - lastCollectedAt > SAME_RUN_MS) return false;
    const startedAt = runStartedAt.get(userId);
    const currentAt = collects.month(userId, currentMonth(now)).collectedAt;
    return startedAt !== undefined && currentAt !== null && currentAt >= startedAt;
  };

  return {
    captureMonth,
    pendingMonths,
    runStarted(userId) {
      runStartedAt.set(userId, clock());
    },
    absorbFailure(account, failedMonth) {
      const now = clock();
      const pending = pendingMonths(account);
      if (failedMonth === undefined && !followsThisMonth(account.userId)) return false;
      const month = failedMonth ?? pending[0];
      if (month === undefined) return false;
      // 그사이 채워졌거나 달이 바뀌어 더 채울 달이 아니다. 적을 것도, 화면에 띄울 것도 없다.
      if (!pending.includes(month)) return month < currentMonth(now);
      const failedBefore = collects.months(account.userId).has(month);
      collects.saveMonth(account.userId, account.teamId, month, {
        collectedAt: failedBefore ? now : null,
        emptyPending: false,
      });
      return true;
    },
  };
}
