import type { WelfareCollectStatusMemberDto } from '@deeri/shared';
import { FAILURE_REASON_LABELS } from '../../../../common/welfare-account';
import { kstDateTime, monthNumber } from './dates';

/** 관리자 설정 > 수집 상태의 문구. (순수 계산) */

/** 한 쪽에 보이는 팀원 수 (화면이 스크롤되지 않도록 정한 값) */
export const COLLECT_STATUS_PAGE_SIZE = 5;
/** 탭이 보이는 동안 다시 묻는 간격 */
export const COLLECT_STATUS_REFRESH_MS = 30_000;

type AccountStatus = WelfareCollectStatusMemberDto['accountStatus'];

/** 색이 아니라 글자와 무늬로 구분한다. */
export const COLLECT_ACCOUNT_LABELS: Readonly<Record<AccountStatus, string>> = {
  verified: '인증됨',
  none: '미인증',
  blocked: '재인증 필요',
};

export const CAPTURE_STATE_LABELS: Readonly<Record<WelfareCollectStatusMemberDto['lastMonthCapture'], string>> = {
  none: '없음',
  unsigned: '서명 전',
  signed: '서명 완료',
  deemed: '자동 서명',
};

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** "방금 전", "12분 전", "3시간 전", "2일 전". 해석할 수 없으면 null */
export function relativeTime(iso: string, now: Date): string | null {
  const time = new Date(iso).getTime();
  if (Number.isNaN(time)) return null;
  const elapsed = now.getTime() - time;
  if (elapsed < MINUTE_MS) return '방금 전';
  if (elapsed < HOUR_MS) return `${Math.floor(elapsed / MINUTE_MS)}분 전`;
  if (elapsed < DAY_MS) return `${Math.floor(elapsed / HOUR_MS)}시간 전`;
  return `${Math.floor(elapsed / DAY_MS)}일 전`;
}

/** 마지막 수집: "3시간 전 (2026.12.09 10:30)" 또는 "아직 없음" */
export function lastCollectedText(lastCollectedAt: string | null, now: Date): string {
  const relative = lastCollectedAt === null ? null : relativeTime(lastCollectedAt, now);
  return relative === null ? '아직 없음' : `${relative} (${kstDateTime(lastCollectedAt)})`;
}

/** 마지막 수집이 실패했으면 그 이유: "로그인 실패 (2026.12.09 10:30)". 없으면 null */
export const lastErrorText = (lastError: WelfareCollectStatusMemberDto['lastError']): string | null =>
  lastError ? `${FAILURE_REASON_LABELS[lastError.reason]} (${kstDateTime(lastError.at)})` : null;

/** 그 달 취합의 대상인지. none: 취합을 요청하지 않았다 / others: 요청한 뒤에 들어와 대상이 아니다 */
export type CaptureRequest = 'target' | 'others' | 'none';

const UNASKED_LABELS: Readonly<Record<Exclude<CaptureRequest, 'target'>, string>> = {
  none: '있음 (취합 요청 전)',
  others: '있음 (서명 대상 아님)',
};

/** "11월 캡처: 서명 전". 요청받지 않은 캡처(서버는 deemed로 준다)를 기한이 지난 것처럼 적지 않는다. */
export function captureText(
  captureMonth: string,
  state: WelfareCollectStatusMemberDto['lastMonthCapture'],
  request: CaptureRequest,
): string {
  const label = state === 'deemed' && request !== 'target' ? UNASKED_LABELS[request] : CAPTURE_STATE_LABELS[state];
  return `${monthNumber(captureMonth)}월 캡처: ${label}`;
}
