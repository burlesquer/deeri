import type { WelfareSummaryDto } from '@deeri/shared';
import { dotted, monthNumberOf, yearOf } from './dates.js';

/** 슬랙 DM 문구. 예전 복리후생비 봇이 보내던 형식을 그대로 따른다. */

interface MessageItem {
  date: string;
  merchant: string;
  amount: number;
}

/** 천 단위 쉼표 + '원' */
export function won(amount: number): string {
  return `${amount.toLocaleString('en-US')}원`;
}

const period = (from: string, to: string): string => `${dotted(from)} ~ ${dotted(to)}`;
const itemLine = (item: MessageItem): string =>
  `${item.date} ${item.merchant.trim()} ${won(item.amount)}`;

export interface NewItemsMessageInput {
  from: string;
  to: string;
  /** 수집 전/후의 이번 달 사용금액 */
  previousTotal: number;
  total: number;
  remainingAmount: number;
  newItems: readonly MessageItem[];
  /** 이번 달 전체 내역 */
  items: readonly MessageItem[];
}

/** 매시 수집에서 새 결제내역이 나왔을 때 */
export function newItemsMessage(input: NewItemsMessageInput): string {
  const diff = input.total - input.previousTotal;
  const diffText = diff >= 0 ? `(+${won(diff)})` : `(-${won(Math.abs(diff))})`;
  const lines = [
    `💳 ${monthNumberOf(input.to)}월 법인카드 이용내역 업데이트`,
    '',
    `기간: ${period(input.from, input.to)}`,
    `사용금액: ${won(input.previousTotal)} → ${won(input.total)} ${diffText}`,
    `잔여 복리후생비: ${won(input.remainingAmount)}`,
  ];
  if (input.newItems.length > 0) lines.push('', '📌 신규 내역', '', ...input.newItems.map(itemLine));
  if (input.items.length > 0) lines.push('', '📋 전체 내역', '', ...input.items.map(itemLine));
  return lines.join('\n');
}

/** 아침 브리핑 */
export function briefingMessage(nickname: string, summary: WelfareSummaryDto): string {
  const month = monthNumberOf(summary.month);
  return [
    `☀️ 좋은 아침, ${nickname}님! ${month}월 법인카드 브리핑`,
    `기간: ${period(summary.from, summary.to)}`,
    '',
    `💳 사용가능금액: ${won(summary.availableAmount)}`,
    `   └ 전월잔액 ${won(summary.prevBalance)} + 이번달 크레딧 ${won(summary.monthlyCredit)}`,
    `💸 현재 사용금액: ${won(summary.usedAmount)} (${summary.usedPercent}%)`,
    `💰 남은 잔액: ${won(summary.remainingAmount)}`,
    '',
    `📅 ${month}월 남은 일수: ${summary.daysLeft}일`,
    `💡 일평균 사용 가능: ${won(summary.dailyBudget)}`,
  ].join('\n');
}

/** 지난달 최종 캡처가 준비됐을 때 */
export function captureMessage(month: string): string {
  return `📸 ${yearOf(month)}년 ${monthNumberOf(month)}월 법인카드 이용내역 최종 캡처가 준비됐습니다. Deeri 앱 > 복리후생비 > 사용내역 > 캡처에서 확인하고 서명해 주세요.`;
}

/** 로그인 실패가 쌓여 계정이 잠겼을 때 한 번 보낸다. */
export function blockedMessage(): string {
  return '⚠️ 우리카드 로그인에 3번 실패해 복리후생비 수집을 멈췄습니다. Deeri 앱 > 복리후생비 > 계정에서 재인증해 주세요.';
}
