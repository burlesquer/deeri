import { addMonths, dayOf, daysInMonth, firstDay, monthOf, monthsBetween } from './dates.js';
import type { WelfareSummaryDto } from '@deeri/shared';

/** 복후비 관리자가 기입한 전월 잔액. month는 기입한 달이고 amount는 "그 달의" 전월 잔액이다. */
export interface BalanceAnchor {
  month: string;
  amount: number;
}

export interface BalanceSources {
  /** 기입한 달마다 하나. 순서는 상관없다. */
  anchors: readonly BalanceAnchor[];
  /** 그 달의 팀 크레딧 */
  creditOf(month: string): number;
  /** 그 달에 그 사람이 쓴 금액 합계 */
  usedOf(month: string): number;
}

/**
 * 어떤 달의 전월 잔액.
 * 기입한 달이면 기입한 값, 그 뒤의 달이면 한 달씩 "전월잔액 + 크레딧 - 사용금액"을 굴려 온 값.
 * 여러 번 기입했으면 그 달까지의 마지막 것에서 굴린다: 나중에 고쳐도 앞 달의 값은 바뀌지 않는다.
 * 기입하지 않았거나 처음 기입한 달보다 앞이면 0.
 */
export function prevBalanceOf(month: string, sources: BalanceSources): number {
  const anchor = sources.anchors
    .filter((entry) => entry.month <= month)
    .reduce<BalanceAnchor | null>((latest, entry) => (latest && latest.month > entry.month ? latest : entry), null);
  if (!anchor) return 0;
  return monthsBetween(anchor.month, addMonths(month, -1)).reduce(
    (balance, past) => balance + sources.creditOf(past) - sources.usedOf(past),
    anchor.amount,
  );
}

export interface MonthBalance {
  month: string;
  prevBalance: number;
  monthlyCredit: number;
  /** 전월잔액 + 그 달 크레딧 */
  availableAmount: number;
  usedAmount: number;
  remainingAmount: number;
  /**
   * 사용가능금액 대비 사용 비율 (반올림한 정수 %).
   * 사용가능금액이 0 이하면(전월 잔액이 크레딧보다 큰 마이너스) 비율을 낼 수 없다: 쓴 것이 있으면 100, 없으면 0으로 본다.
   */
  usedPercent: number;
}

/** 쓸 수 있는 금액이 없는데 쓴 것이 있으면 다 쓴 것(100%)으로 보여 준다. 0%로 두면 초과 사용이 안 쓴 것처럼 보인다. */
function usedPercentOf(usedAmount: number, availableAmount: number): number {
  if (availableAmount > 0) return Math.round((usedAmount / availableAmount) * 100);
  return usedAmount > 0 ? 100 : 0;
}

export function monthBalanceOf(month: string, sources: BalanceSources): MonthBalance {
  const prevBalance = prevBalanceOf(month, sources);
  const monthlyCredit = sources.creditOf(month);
  const usedAmount = sources.usedOf(month);
  const availableAmount = prevBalance + monthlyCredit;
  return {
    month,
    prevBalance,
    monthlyCredit,
    availableAmount,
    usedAmount,
    remainingAmount: availableAmount - usedAmount,
    usedPercent: usedPercentOf(usedAmount, availableAmount),
  };
}

/** 오늘을 포함해 그 달에 남은 일수. 최소 1 */
export function daysLeftIn(todayDate: string): number {
  return Math.max(1, daysInMonth(monthOf(todayDate)) - dayOf(todayDate) + 1);
}

/** 오늘이 속한 달의 요약 (아침 브리핑과 같은 내용) */
export function summaryOf(todayDate: string, sources: BalanceSources): WelfareSummaryDto {
  const balance = monthBalanceOf(monthOf(todayDate), sources);
  const daysLeft = daysLeftIn(todayDate);
  return {
    ...balance,
    from: firstDay(balance.month),
    to: todayDate,
    daysLeft,
    dailyBudget: Math.floor(balance.remainingAmount / daysLeft),
  };
}

/** effective_month가 그 달 이하인 것 중 가장 최근 크레딧. 없으면 기본값. */
export function creditFor(
  month: string,
  history: readonly { effectiveMonth: string; amount: number }[],
  fallback: number,
): number {
  const applicable = history
    .filter((entry) => entry.effectiveMonth <= month)
    .reduce<{ effectiveMonth: string; amount: number } | null>(
      (latest, entry) => (!latest || entry.effectiveMonth > latest.effectiveMonth ? entry : latest),
      null,
    );
  return applicable ? applicable.amount : fallback;
}
