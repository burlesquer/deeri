import type { LeaveKind, LeaveState, MailplugAnnual, MailplugLeave } from './mailplug';
import { isWeekend } from './rest-days';

/** 연차의 양과 날짜 계산. (순수 계산) 메일플러그 화면처럼 하루는 8시간이다. */
const SECONDS_PER_HOUR = 3_600;
const HOURS_PER_DAY = 8;
export const DAY_SEC = HOURS_PER_DAY * SECONDS_PER_HOUR;
export const HALF_DAY_SEC = DAY_SEC / 2;
const DAY_MS = 86_400_000;
const WEEKDAY_NAMES = ['일', '월', '화', '수', '목', '금', '토'] as const;
const NO_KNOWN_HOLIDAYS: ReadonlySet<string> = new Set();

/** 초를 '5d 4h'처럼 적는다. 0이면 '0h'. 초과해 쓴 양(음수)은 '-1d 4h'처럼 앞에 -를 붙인다. */
export function formatAmount(seconds: number): string {
  const hours = Math.round((Math.abs(seconds) / SECONDS_PER_HOUR) * 10) / 10;
  const days = Math.floor(hours / HOURS_PER_DAY);
  const rest = Math.round((hours - days * HOURS_PER_DAY) * 10) / 10;
  const text = [days ? `${days}d` : '', rest || !days ? `${rest}h` : ''].filter(Boolean).join(' ');
  return seconds < 0 && hours > 0 ? `-${text}` : text;
}

export const KIND_LABELS: Readonly<Record<LeaveKind, string>> = { full: '종일', am: '오전', pm: '오후' };
export const STATE_LABELS: Readonly<Record<LeaveState, string>> = { wait: '결재 대기', approve: '승인', reject: '반려' };

/** '연차 · 종일', '반차 · 오후', '경조휴가 · 종일' */
export function leaveLabel(form: string, kind: LeaveKind): string {
  const name = form === '연차' && kind !== 'full' ? '반차' : form;
  return `${name} · ${KIND_LABELS[kind]}`;
}

const utcOf = (day: string): number => Date.parse(`${day}T00:00:00Z`);
const dayOf = (time: number): string => new Date(time).toISOString().slice(0, 10);

/** from부터 to까지의 날들. 앞뒤가 바뀌었으면 빈 목록 */
export function daysBetween(from: string, to: string): readonly string[] {
  const [start, end] = [utcOf(from), utcOf(to)];
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return [];
  return Array.from({ length: Math.round((end - start) / DAY_MS) + 1 }, (_, index) => dayOf(start + index * DAY_MS));
}

export { isWeekend };

/** '2026-12-24' → '12.24(목)' */
export function dayLabel(day: string): string {
  const weekday = WEEKDAY_NAMES[new Date(utcOf(day)).getUTCDay()] ?? '';
  return `${day.slice(5, 7)}.${day.slice(8, 10)}(${weekday})`;
}

/** 하루면 그날만, 여러 날이면 '10.12(월) ~ 10.13(화)' */
export const periodLabel = (from: string, to: string): string =>
  from === to ? dayLabel(from) : `${dayLabel(from)} ~ ${dayLabel(to)}`;

/**
 * 신청하면 쓰게 될 양의 어림값: 주말과 공휴일을 뺀 날마다 하루(반차는 반나절).
 * 공휴일은 건네받은 것(holidays: 그 날짜가 들어 있는지만 본다)만 안다. 받아 둔 자료가 없으면 주말만 뺀다.
 * 어림값일 뿐이고, 실제로 깎이는 양은 메일플러그가 계산한다.
 */
export function estimateSpendSec(
  kind: LeaveKind,
  from: string,
  to: string,
  holidays: { has(day: string): boolean } = NO_KNOWN_HOLIDAYS,
): number {
  const workdays = daysBetween(from, to).filter((day) => !isWeekend(day) && !holidays.has(day)).length;
  return kind === 'full' ? workdays * DAY_SEC : Math.min(workdays, 1) * HALF_DAY_SEC;
}

/** 오늘이 들어 있는 해의 연차. 없으면 가장 늦게 시작하는 것 */
export function currentAnnual(annuals: readonly MailplugAnnual[], today: string): MailplugAnnual | null {
  const sorted = [...annuals].sort((a, b) => a.from.localeCompare(b.from));
  return sorted.find((annual) => annual.from <= today && today < annual.to) ?? sorted.at(-1) ?? null;
}

/** 연차 막대의 칸 수: 쓴 칸, 결재를 기다리는 칸, 남은 칸. 한 칸이 반나절이다. */
export function annualBar(annual: MailplugAnnual): { used: number; wait: number; rest: number } {
  const cells = (seconds: number): number => Math.max(0, Math.round(seconds / HALF_DAY_SEC));
  const total = cells(annual.totalSec);
  const used = Math.min(cells(annual.usedSec), total);
  const wait = Math.min(cells(annual.waitSec), total - used);
  return { used, wait, rest: total - used - wait };
}

export const coversDay = (leave: Pick<MailplugLeave, 'from' | 'to'>, day: string): boolean =>
  leave.from <= day && day <= leave.to;

export interface LeaveDay {
  /** 그날 쉬는 사람 수 */
  count: number;
  /** 그날의 내 휴가: 승인됐으면 approve, 결재를 기다리면 wait, 없으면 null */
  mine: 'approve' | 'wait' | null;
}

/** 달력의 날마다: 쉬는 사람 수와 내 휴가 표시. 반려된 휴가는 세지 않는다. */
export function leaveDays(leaves: readonly MailplugLeave[], month: string): ReadonlyMap<string, LeaveDay> {
  const days = new Map<string, LeaveDay>();
  for (const leave of leaves) {
    if (leave.state === 'reject') continue;
    for (const day of daysBetween(leave.from, leave.to)) {
      if (!day.startsWith(month)) continue;
      const known = days.get(day) ?? { count: 0, mine: null };
      const mine = leave.mine ? (leave.state === 'approve' || known.mine === 'approve' ? 'approve' : 'wait') : known.mine;
      days.set(day, { count: known.count + 1, mine });
    }
  }
  return days;
}

/** 고른 날의 휴가: 내 것이 맨 위, 그다음은 이름순 */
export function leavesOn(leaves: readonly MailplugLeave[], day: string): readonly MailplugLeave[] {
  return leaves
    .filter((leave) => leave.state !== 'reject' && coversDay(leave, day))
    .sort((a, b) => Number(b.mine) - Number(a.mine) || a.name.localeCompare(b.name, 'ko'));
}
