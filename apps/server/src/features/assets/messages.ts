import { kstTime, monthNumberOf, dayOf, yearOf } from '../welfare/dates.js';

/** 팀 자산 슬랙 DM 문구 */

const twoDigits = (value: number): string => String(value).padStart(2, '0');

/** 예: 2026년 6월 17일 22:00 (KST) */
export function deadlineText(epochMs: number): string {
  const { date, hour, minute } = kstTime(epochMs);
  return `${yearOf(date)}년 ${monthNumberOf(date)}월 ${dayOf(date)}일 ${twoDigits(hour)}:${twoDigits(minute)}`;
}

/** 자산 관리자가 취합 알림을 보냈을 때, 대상 팀원 모두에게 */
export function collectionRequestMessage(deadline: number): string {
  return [
    '📦 자산 취합 요청이 왔습니다.',
    'Deeri 앱 > 자산 > 현황에서 내 자산을 확인하고 서명해 주세요.',
    `서명 기한: ${deadlineText(deadline)}까지 (기한이 지나면 서명 기한 지남으로 처리됩니다.)`,
  ].join('\n');
}

/** 사람이 지은 이름이 슬랙 링크·멘션 문법(<…>)으로 읽히지 않게 한다. */
export const escapeSlackText = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** 자산 슬랙 봇 토큰을 등록할 때 자산 관리자에게 보내는 시험 DM */
export function slackConnectedMessage(teamName: string): string {
  return `✅ Deeri 자산 알림 봇이 연결됐습니다. (${escapeSlackText(teamName)})`;
}
