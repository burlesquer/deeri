/**
 * 회의실 예약의 시간 계산. (순수 계산)
 * 날짜는 한국 시간 'YYYY-MM-DD', 시각은 그날 자정부터 센 분이다. 컴퓨터의 시간대와 상관없이 같은 답을 낸다.
 */
const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'] as const;

const pad = (value: number): string => String(value).padStart(2, '0');

/** 870 → '14:30' */
export const formatMin = (min: number): string => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;

/** 90 → '1시간 30분' */
export function formatDuration(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return [hours ? `${hours}시간` : '', rest ? `${rest}분` : ''].filter(Boolean).join(' ') || '0분';
}

const kstShifted = (now: Date): Date => new Date(now.getTime() + KST_OFFSET_MS);

export const kstToday = (now: Date = new Date()): string => kstShifted(now).toISOString().slice(0, 10);

/** 지금이 한국 시간으로 자정부터 몇 분째인지 */
export function kstNowMinutes(now: Date = new Date()): number {
  const shifted = kstShifted(now);
  return shifted.getUTCHours() * 60 + shifted.getUTCMinutes();
}

export interface KstMoment {
  day: string;
  min: number;
}

/** ISO 시각을 한국 시간의 날짜와 분으로. 해석할 수 없으면 null */
export function kstMoment(iso: string): KstMoment | null {
  const time = new Date(iso).getTime();
  if (Number.isNaN(time)) return null;
  const shifted = new Date(time + KST_OFFSET_MS);
  return { day: shifted.toISOString().slice(0, 10), min: shifted.getUTCHours() * 60 + shifted.getUTCMinutes() };
}

/** 한국 시간의 날짜와 분을 UTC ISO 시각으로 ('2026-12-09', 840 → '2026-12-09T05:00:00.000Z') */
export function toIso(day: string, min: number): string {
  return new Date(Date.parse(`${day}T00:00:00.000Z`) - KST_OFFSET_MS + min * MINUTE_MS).toISOString();
}

export function shiftDay(day: string, delta: number): string {
  const time = Date.parse(`${day}T00:00:00.000Z`);
  return Number.isNaN(time) ? day : new Date(time + delta * DAY_MS).toISOString().slice(0, 10);
}

/** '2026-12-09' → '12월 9일 (수)' */
export function dayLabel(day: string): string {
  const date = new Date(`${day}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime())) return day;
  return `${date.getUTCMonth() + 1}월 ${date.getUTCDate()}일 (${WEEKDAYS[date.getUTCDay()]})`;
}

/** 두 구간이 겹치는지. 끝과 시작이 맞닿은 것은 겹치지 않는다. */
export const overlaps = (aStart: number, aEnd: number, bStart: number, bEnd: number): boolean =>
  aStart < bEnd && bStart < aEnd;

/** 아사나 작업 이름: '[14:00-15:00] 주간 회의'. 슬랙 알림과 목록이 이 표기를 읽는다. */
export const taskName = (title: string, startMin: number, endMin: number): string =>
  `[${formatMin(startMin)}-${formatMin(endMin)}] ${title.trim()}`;

const NAME_PREFIX = /^\s*\[\s*(\d{1,2}):(\d{2})\s*[-~]\s*(\d{1,2}):(\d{2})\s*\]\s*/;

export interface ParsedTaskName {
  title: string;
  /** 이름 앞에 적힌 시간. 없거나 말이 안 되면 null */
  range: { startMin: number; endMin: number } | null;
}

/** 작업 이름에서 앞의 [시작-마감]을 떼어 낸다. 사람이 직접 적은 이름도 받아들인다. */
export function parseTaskName(name: string): ParsedTaskName {
  const match = NAME_PREFIX.exec(name);
  if (!match) return { title: name.trim(), range: null };
  const startMin = Number(match[1]) * 60 + Number(match[2]);
  const endMin = Number(match[3]) * 60 + Number(match[4]);
  const valid = Number(match[2]) < 60 && Number(match[4]) < 60 && endMin <= 24 * 60 && startMin < endMin;
  return { title: name.slice(match[0].length).trim(), range: valid ? { startMin, endMin } : null };
}
