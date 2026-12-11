import { kstTime } from './dates.js';

/**
 * 예약 작업의 "지금 무엇을 돌려야 하는가"만 정한다. 타이머도 DB도 모른다.
 * 수집과 캡처는 각자의 PC가 하므로 서버에는 두 가지만 남았다.
 *
 * - purge:    하루 한 번. 보관 기간(작년 1월 1일)보다 오래된 자료를 지운다.
 * - briefing: 매일 09:30(KST)부터. 올라와 있는 내역으로 아침 브리핑을 보낸다.
 *             서버가 꺼져 있었으면 켜진 뒤에 따라잡는다.
 */
export type JobName = 'purge' | 'briefing';

export interface DueJob {
  job: JobName;
  /** 같은 (job, runKey)는 한 번만 돈다. */
  runKey: string;
}

export const BRIEFING_HOUR = 9;
export const BRIEFING_MINUTE = 30;

export function dueJobs(
  epochMs: number,
  hasRun: (job: JobName, runKey: string) => boolean,
): DueJob[] {
  const { date, hour, minute } = kstTime(epochMs);
  const pastBriefingTime = hour > BRIEFING_HOUR || (hour === BRIEFING_HOUR && minute >= BRIEFING_MINUTE);
  const candidates: (DueJob | null)[] = [
    { job: 'purge', runKey: date },
    pastBriefingTime ? { job: 'briefing', runKey: date } : null,
  ];
  return candidates.filter(
    (due): due is DueJob => due !== null && !hasRun(due.job, due.runKey),
  );
}
