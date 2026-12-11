const MS_PER_SECOND = 1000;
const SECONDS_PER_MINUTE = 60;

/** 인증번호를 다시 받을 수 있게 되기까지의 대기 시간 */
export const RESEND_DELAY_SECONDS = 30;

/** 목표 시각까지 남은 초. 지났으면 0. */
export function remainingSeconds(targetMs: number, nowMs: number): number {
  return Math.max(0, Math.ceil((targetMs - nowMs) / MS_PER_SECOND));
}

/** 299 -> "4:59" */
export function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const minutes = Math.floor(safe / SECONDS_PER_MINUTE);
  const seconds = String(safe % SECONDS_PER_MINUTE).padStart(2, '0');
  return `${minutes}:${seconds}`;
}
