import { escapeSlackText } from '../assets/messages.js';
import { createCollectionMessages, type CollectionMessages } from '../collections/messages.js';
import { dayOf, monthNumberOf } from '../welfare/dates.js';
import { weekEndOf } from './week.js';

/** 주간보고서 슬랙 DM 문구 */

const shortDate = (date: string): string => `${monthNumberOf(date)}월 ${dayOf(date)}일`;

/** "12월 14일 ~ 12월 18일" */
export const weekRangeText = (week: string): string => `${shortDate(week)} ~ ${shortDate(weekEndOf(week))}`;

/** 지난주 취합이면 어느 주인지 적는다. */
export function weeklyReportCollectionMessages(week: string, isCurrent: boolean): CollectionMessages {
  const which = isCurrent ? '이번 주' : weekRangeText(week);
  return createCollectionMessages({
    name: '주간보고서',
    guide: `Deeri 앱 > 주간보고서 > 작성에서 ${which} 업무를 확인하고 서명해 주세요.`,
  });
}

/** 슬랙 봇 토큰을 등록할 때 주간보고서 관리자에게 보내는 시험 DM */
export function slackConnectedMessage(teamName: string): string {
  return `✅ Deeri 주간보고서 알림 봇이 연결됐습니다. (${escapeSlackText(teamName)})`;
}
