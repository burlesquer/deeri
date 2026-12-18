import type { WelfareSummaryDto } from '@deeri/shared';
import { deadlineText } from '../assets/messages.js';
import { createCollectionMessages, type CollectionMessages } from '../collections/messages.js';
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

const SIGN_GUIDE = 'Deeri 앱 > 복리후생비 > 사용내역 > 캡처에서 확인하고 서명해 주세요.';
const CAPTURE_GUIDE = 'PC에서 Deeri를 켜 두고, 재인증이 필요하면 복리후생비 > 계정에서 인증해 주세요.';

/** 취합 요청 전에 지난달 최종 캡처가 준비됐을 때 */
export function captureMessage(month: string): string {
  return `📸 ${yearOf(month)}년 ${monthNumberOf(month)}월 법인카드 이용내역 최종 캡처가 준비됐습니다. 복후비 관리자가 취합을 요청하면 서명할 수 있습니다.`;
}

/** 취합 요청을 받고도 캡처가 없던 사람의 캡처가 만들어졌을 때 */
export function captureToSignMessage(month: string, deadline: number): string {
  return [
    `📸 복리후생비 ${monthNumberOf(month)}월 캡처가 만들어졌습니다.`,
    SIGN_GUIDE,
    `서명 기한: ${deadlineText(deadline)}까지 (지나면 자동 서명)`,
  ].join('\n');
}

/** 그 달 취합의 문구. 캡처가 없는 사람에게는 서명하라는 말 대신 캡처를 만드는 방법을 알린다. */
export function welfareCollectionMessages(month: string, hasCapture: boolean): CollectionMessages {
  const name = `복리후생비 ${monthNumberOf(month)}월`;
  if (hasCapture) return createCollectionMessages({ name, guide: SIGN_GUIDE });
  // 캡처가 없는 사람은 기한이 지나도 자동 서명되지 않는다.
  const asking = (title: string, guide: string, deadline: number): string =>
    [title, guide, `서명 기한: ${deadlineText(deadline)}까지`].join('\n');
  const missing = `지금은 캡처가 없습니다. ${CAPTURE_GUIDE}`;
  return {
    ...createCollectionMessages({ name, guide: missing }),
    requested: (deadline) => asking(`${name} 취합 요청이 왔는데, 아직 캡처가 없습니다.`, CAPTURE_GUIDE, deadline),
    deadlineChanged: (deadline) => asking(`${name} 서명 기한이 바뀌었습니다.`, missing, deadline),
    askedAgain: (deadline) => asking(`${name} 취합을 다시 요청했습니다.`, missing, deadline),
  };
}

/** 로그인 실패가 쌓여 계정이 잠겼을 때 한 번 보낸다. */
export function blockedMessage(): string {
  return '⚠️ 우리카드 로그인에 3번 실패해 복리후생비 수집을 멈췄습니다. Deeri 앱 > 복리후생비 > 계정에서 재인증해 주세요.';
}
