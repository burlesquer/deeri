import { WELFARE_LIMITS, type WelfareCaptureStatus } from '@deeri/shared';
import type { CaptureRecord } from './captureRepository.js';
import { addMonths, monthStart } from './dates.js';

const HOUR_MS = 60 * 60 * 1000;
/** 캡처가 발급된 뒤 서명할 수 있는 시간 */
export const SIGN_WINDOW_MS = WELFARE_LIMITS.captureSignWindowHours * HOUR_MS;

type Issued = Pick<CaptureRecord, 'createdAt' | 'signedAt'>;

/** 서명 기한. 이 시각부터는 서명할 수 없고 서명한 것으로 본다. */
export function signDeadlineOf(capture: Pick<CaptureRecord, 'createdAt'>): number {
  return capture.createdAt + SIGN_WINDOW_MS;
}

/**
 * 캡처의 서명 상태. 따로 저장하지 않고 시각으로 정한다(기한이 지나는 순간 바뀐다).
 * 서명했으면 signed, 서명하지 않았고 기한 전이면 unsigned, 기한이 지났으면 deemed(서명 간주).
 */
export function captureStatusOf(capture: Issued, now: number): WelfareCaptureStatus {
  if (capture.signedAt !== null) return 'signed';
  return now < signDeadlineOf(capture) ? 'unsigned' : 'deemed';
}

/** 그 달이 끝나는 시각(다음 달 1일 00:00 KST). 이때부터 그 달의 장부를 내려받을 수 있다. */
export function monthEndOf(month: string): number {
  return monthStart(addMonths(month, 1));
}

/**
 * 그 달의 캡처가 없는 사람이 장부를 막는 마지막 시각: 달이 끝나고 서명 기한만큼 지난 때.
 * 이때부터는 캡처가 없는 사람을 기다리지 않고, 이 뒤에 도착한 캡처도 장부를 다시 막지 않는다.
 */
export function missingCaptureDeadlineOf(month: string): number {
  return monthEndOf(month) + SIGN_WINDOW_MS;
}

/** 장부에 들어갈 사람의 그 달 캡처(없으면 null)가 지금 내려받기를 막는지 */
export function blocksLedger(capture: Issued | null, month: string, now: number): boolean {
  const missingDeadline = missingCaptureDeadlineOf(month);
  if (capture === null) return now < missingDeadline;
  return captureStatusOf(capture, now) === 'unsigned' && capture.createdAt < missingDeadline;
}

/** 이 시각보다 뒤에 발급된 서명 전 캡처만 아직 서명할 수 있다. */
export function openSignWindowStart(now: number): number {
  return now - SIGN_WINDOW_MS;
}
