import type { WelfareLedgerStatusDto, WelfareLedgerStatusMemberDto } from '@deeri/shared';
import { excludedNamesText } from './labels';
import { DEEMED_LABEL, remainingAmount } from './sign-deadline';

/** 다운로드 화면의 장부 준비 상태 문구. (순수 계산) */

/** 한 쪽에 보이는 팀원 수 (화면이 스크롤되지 않도록 정한 값) */
export const LEDGER_MEMBERS_PAGE_SIZE = 5;
/** 화면이 보이는 동안 다시 묻는 간격: 모두 끝나면 버튼이 저절로 열린다. */
export const LEDGER_STATUS_REFRESH_MS = 30_000;

const NO_CAPTURE_PASSED = '캡처 없음 (기한 지남)';

const isDone = (member: Pick<WelfareLedgerStatusMemberDto, 'capture'>): boolean =>
  member.capture === 'signed' || member.capture === 'deemed';

/** 서명했거나 서명 기한이 지난 사람 수 */
export const ledgerDoneCount = (members: readonly Pick<WelfareLedgerStatusMemberDto, 'capture'>[]): number =>
  members.filter(isDone).length;

/** "서명 4명 중 2명 완료" */
export const ledgerProgressText = (members: readonly Pick<WelfareLedgerStatusMemberDto, 'capture'>[]): string =>
  `서명 ${members.length}명 중 ${ledgerDoneCount(members)}명 완료`;

/**
 * 팀원 한 사람의 상태. 남은 시간이 다 됐는데 서버의 새 답이 아직 오지 않았으면,
 * 0분을 보여 주는 대신 기한이 지난 뒤의 모습으로 적는다.
 */
export function ledgerMemberState(
  member: Pick<WelfareLedgerStatusMemberDto, 'capture' | 'blocking' | 'signDeadline'>,
  missingDeadline: string,
  now: number,
): string {
  if (member.capture === 'signed') return '서명 완료';
  if (member.capture === 'deemed') return DEEMED_LABEL;
  if (member.capture === 'unsigned') {
    if (!member.blocking) return '서명 대기 (장부에는 영향 없음)';
    const left = member.signDeadline === null ? null : remainingAmount(member.signDeadline, now);
    return left === null ? DEEMED_LABEL : `서명 대기 · ${left} 남음`;
  }
  const left = member.blocking ? remainingAmount(missingDeadline, now) : null;
  return left === null ? NO_CAPTURE_PASSED : `캡처 없음 · ${left} 뒤 제외`;
}

/** 지금 내려받을 수 없는 이유 한 줄. 받을 수 있으면 null */
export function ledgerBlocker(status: WelfareLedgerStatusDto, currentMonth: string): string | null {
  if (status.ready) return null;
  if (status.month >= currentMonth) return '이번 달 장부는 다음 달에 받을 수 있습니다.';
  if (status.members.length === 0) return '장부에 들어갈 팀원이 없습니다.';
  return `아직 ${status.members.filter((member) => member.blocking).length}명을 기다리고 있습니다.`;
}

/** 팀원별 상태 목록을 보여 줄지: 끝난 달인데 아직 받을 수 없을 때만 */
export const showsLedgerMembers = (status: WelfareLedgerStatusDto, currentMonth: string): boolean =>
  !status.ready && status.month < currentMonth && status.members.length > 0;

/** "전월 잔액 미입력으로 제외: 홍길동, 김철수". 빠진 사람이 없으면 null */
export const ledgerExcludedText = (nicknames: readonly string[]): string | null =>
  nicknames.length > 0 ? `전월 잔액 미입력으로 제외: ${excludedNamesText(nicknames)}` : null;
