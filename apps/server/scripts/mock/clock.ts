import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { currentMonth, monthStart } from '../../src/features/welfare/dates.js';

const OFFSET_FILE = 'clock-offset';
const HOUR = 60 * 60 * 1000;
/** 목업의 시계가 시작하는 때: 이번 달 2일 10:00 KST */
const SCENARIO_DAY_OFFSET = 24 * HOUR + 10 * HOUR;

/**
 * 목업을 채우는 순간 목업 서버가 "지금"으로 여길 시각: 실제 이번 달의 2일 10:00 KST.
 * 지난달 캡처가 없는 사람이 장부를 막는 기한(이번 달 3일 12:00 KST)이 아직 26시간 남은 때라,
 * 실제 날짜가 며칠이든 "아직 막고 있는 캡처 없음"을 볼 수 있다.
 */
export function scenarioStart(realNow: number): number {
  return monthStart(currentMonth(realNow)) + SCENARIO_DAY_OFFSET;
}

/** 목업 시계와 실제 시계의 차이(ms)를 목업 폴더에 적어 둔다. 서버를 다시 켜도 같은 차이로 이어진다. */
export function saveClockOffset(dataDir: string, offsetMs: number): void {
  mkdirSync(dataDir, { recursive: true });
  writeFileSync(join(dataDir, OFFSET_FILE), `${Math.round(offsetMs)}\n`);
}

/** 적어 둔 차이. 없거나 숫자가 아니면 0(실제 시각) */
export function loadClockOffset(dataDir: string): number {
  const path = join(dataDir, OFFSET_FILE);
  if (!existsSync(path)) return 0;
  const offset = Number(readFileSync(path, 'utf8').trim());
  return Number.isFinite(offset) ? offset : 0;
}

/** 실제 시계와 같은 빠르기로 가되 offsetMs만큼 밀린 시계 */
export function offsetClock(offsetMs: number, realClock: () => number = Date.now): () => number {
  return () => realClock() + offsetMs;
}
