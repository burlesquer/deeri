import {
  WELFARE_DEFAULT_BOT_NAME,
  type WelfareAdminMemberDto,
  type WelfareAlarmsDto,
  type WelfareSlackDto,
} from '@deeri/shared';
import type { LedgerSaveResult } from '../../../../common/payloads';
import { kstDate } from './dates';

/** 화면 문구와 목록 크기. (순수 계산) */

// ---------- 목록의 한 쪽 크기 (화면이 스크롤되지 않도록 정한 값) ----------
/** 결제내역: 신규 내역이 있으면 두 목록이 한 화면에 들어가도록 전체 내역을 줄인다. */
export const transactionPageSizes = (hasNewItems: boolean): { newItems: number; items: number } =>
  hasNewItems ? { newItems: 3, items: 5 } : { newItems: 3, items: 9 };
/** 캘린더 아래, 고른 날의 내역 */
export const DAY_ITEMS_PAGE_SIZE = 3;
/** 관리자 설정 > 팀원 관리 */
/** 전월 잔액을 모두 0원으로 맞추는 버튼과 확인 창 */
export const ZERO_BALANCES_LABEL = '전월 잔액 모두 0원';
export const ZERO_BALANCES_TITLE = '전월 잔액을 모두 0원으로 맞출까요?';
export const ZERO_BALANCES_CONFIRM = '모두 0원으로';
export const ZERO_BALANCES_DETAILS: readonly string[] = [
  '우리카드 인증을 마친 팀원 모두의 전월 잔액이 0원이 됩니다.',
  '이미 넣어 둔 금액도 0원으로 바뀌며, 되돌리려면 한 사람씩 다시 넣어야 합니다.',
  '아직 인증하지 않은 팀원은 바뀌지 않습니다.',
];
/** 0원으로 맞출 사람(인증한 팀원)이 있는지 */
export const canZeroBalances = (members: readonly Pick<WelfareAdminMemberDto, 'verified'>[]): boolean =>
  members.some((member) => member.verified);

export const ADMIN_MEMBERS_PAGE_SIZE = 6;

// ---------- 알림 ----------
export interface AlarmOption {
  key: keyof WelfareAlarmsDto;
  label: string;
  description: string;
}

export const ALARM_OPTIONS: readonly AlarmOption[] = [
  { key: 'briefing', label: '아침 브리핑', description: '매일 09:30 브리핑 DM' },
  { key: 'newItems', label: '신규 내역', description: '새 결제내역이 생기면 DM' },
  { key: 'capture', label: '캡처', description: '매월 1일 전월 캡처가 준비되면 DM' },
];

/** 알림 하나를 켜거나 끈 새 설정 */
export const withAlarm = (alarms: WelfareAlarmsDto, key: keyof WelfareAlarmsDto, on: boolean): WelfareAlarmsDto => ({
  ...alarms,
  [key]: on,
});

// ---------- 팀원 관리 ----------
/** 인증 상태: "인증 2026.12.01" 또는 "미인증" */
export const memberVerifyLabel = (member: Pick<WelfareAdminMemberDto, 'verified' | 'verifiedAt'>): string =>
  member.verified ? `인증 ${kstDate(member.verifiedAt)}` : '미인증';

/** 인증은 됐는데 전월 잔액이 아직 없다: 느낌표를 붙이고 기입을 기다린다. */
export const needsPrevBalance = (member: Pick<WelfareAdminMemberDto, 'verified' | 'prevBalance'>): boolean =>
  member.verified && member.prevBalance === null;

// ---------- 토큰 관리 ----------
/** 지금 어느 봇으로 알림을 보내는지 */
export const slackModeLabel = (slack: Pick<WelfareSlackDto, 'mode'>): string =>
  slack.mode === 'custom' ? '팀 봇' : `기본 봇 (${WELFARE_DEFAULT_BOT_NAME})`;

/** 팀 봇으로 보내다 실패했을 때의 경고 */
export const slackErrorWarning = (lastError: string): string =>
  `이 봇으로 알림을 보내지 못했습니다: ${lastError}; 재인증해 주세요.`;

export const SLACK_DEFAULT_BOT_NOTE = '팀 봇을 등록하면 그 봇 이름으로 알림이 갑니다.';
export const SLACK_VERIFY_NOTE = '저장 전에 토큰과 권한을 확인하고, 내 슬랙으로 시험 DM을 보냅니다.';

export const SLACK_TEST_DM_NOTICE = '저장했습니다. 내 슬랙으로 시험 DM을 보냈으니 확인해 주세요.';
export const SLACK_CLEARED_NOTICE = `기본 봇(${WELFARE_DEFAULT_BOT_NAME})으로 되돌렸습니다.`;

// ---------- 다운로드 ----------
export const LEDGER_SCOPE_NOTE = '인증하고 전월 잔액이 입력된 팀원만 장부에 들어갑니다.';
/** 제외된 사람 이름을 몇 명까지 그대로 적을지 */
const EXCLUDED_NAMES_SHOWN = 3;

/** 제외된 닉네임 목록: 3명까지 적고 나머지는 "외 N명"으로 줄인다. */
export function excludedNamesText(nicknames: readonly string[]): string {
  const shown = nicknames.slice(0, EXCLUDED_NAMES_SHOWN).join(', ');
  const rest = nicknames.length - EXCLUDED_NAMES_SHOWN;
  return rest > 0 ? `${shown} 외 ${rest}명` : shown;
}

/** 다운로드 뒤에 보여 줄 한 줄 (예: "3명 저장됨 · 전월 잔액 미입력으로 제외: 홍길동, 김철수") */
export function ledgerResultText(result: LedgerSaveResult): string {
  if (!result.saved) return '저장을 취소했습니다.';
  const saved = `${result.includedCount}명 저장됨`;
  return result.excludedNicknames.length > 0
    ? `${saved} · 전월 잔액 미입력으로 제외: ${excludedNamesText(result.excludedNicknames)}`
    : saved;
}
