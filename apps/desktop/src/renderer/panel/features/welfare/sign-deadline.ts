import type { WelfareCaptureDto, WelfareCaptureStatus } from '@deeri/shared';
import { kstDate, kstDateTime } from './dates';

/**
 * 캡처 서명 기한의 문구. (순수 계산)
 * 기한이 지나면 서버에 다시 묻기 전에도 화면은 바로 "서명 기한 지남"으로 바뀐다.
 */
const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

/** 남은 시간이 보이는 화면이 시계를 다시 읽는 간격 */
export const DEADLINE_TICK_MS = 30_000;

export const DEEMED_LABEL = '서명 기한 지남';

/** 기한까지 남은 시간: 한 시간 이상이면 "41시간", 그보다 적으면 "12분". 지났거나 읽을 수 없으면 null */
export function remainingAmount(deadlineIso: string, now: number): string | null {
  const left = new Date(deadlineIso).getTime() - now;
  if (Number.isNaN(left) || left <= 0) return null;
  return left >= HOUR_MS ? `${Math.floor(left / HOUR_MS)}시간` : `${Math.ceil(left / MINUTE_MS)}분`;
}

/** "41시간 남음". 지났으면 null */
export function remainingText(deadlineIso: string, now: number): string | null {
  const amount = remainingAmount(deadlineIso, now);
  return amount === null ? null : `${amount} 남음`;
}

/** ISO 시각을 한국 시간 '2026-12-11 21:30'으로. 해석할 수 없으면 '-' */
export const dashedKstDateTime = (iso: string): string => kstDateTime(iso).replaceAll('.', '-');

type CaptureState = NonNullable<WelfareCaptureDto['capture']>;

/** 서명 전 캡처는 기한이 지나는 순간 "서명 기한 지남"이 된다. 서명했거나 이미 그렇게 된 캡처는 그대로다. */
export function effectiveCaptureStatus(
  capture: Pick<CaptureState, 'status' | 'signDeadline'>,
  now: number,
): WelfareCaptureStatus {
  if (capture.status !== 'unsigned') return capture.status;
  return remainingAmount(capture.signDeadline, now) === null ? 'deemed' : 'unsigned';
}

export interface CaptureCard {
  status: WelfareCaptureStatus;
  lead: string;
  /** 작은 글씨 줄들 */
  notes: readonly string[];
  button: string;
}

/** 사용내역 > 캡처의 상태 카드 */
export function captureCard(capture: CaptureState, now: number): CaptureCard {
  const status = effectiveCaptureStatus(capture, now);
  const deadline = dashedKstDateTime(capture.signDeadline);
  if (status === 'unsigned') {
    return {
      status,
      lead: `서명 필요 · ${remainingText(capture.signDeadline, now)}`,
      notes: [`기한 ${deadline} · 기한이 지나면 서명 기한 지남으로 처리됩니다.`],
      button: '열어서 서명하기',
    };
  }
  if (status === 'deemed') {
    return {
      status,
      lead: DEEMED_LABEL,
      notes: [`기한(${deadline})까지 서명하지 않았습니다.`],
      button: '크게 보기',
    };
  }
  return {
    status,
    lead: `서명 완료 ${kstDate(capture.signedAt)}`,
    notes: [`캡처한 날 ${kstDate(capture.createdAt)}`, '서명한 캡처는 보기만 할 수 있습니다.'],
    button: '크게 보기',
  };
}
