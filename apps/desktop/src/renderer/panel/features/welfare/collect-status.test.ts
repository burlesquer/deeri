import { describe, expect, it } from 'vitest';
import {
  CAPTURE_STATE_LABELS,
  captureText,
  COLLECT_ACCOUNT_LABELS,
  COLLECT_STATUS_REFRESH_MS,
  lastCollectedText,
  lastErrorText,
  relativeTime,
} from './collect-status';

const NOW = new Date('2026-12-09T03:00:00.000Z');
const ago = (ms: number): string => new Date(NOW.getTime() - ms).toISOString();
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

describe('collect status labels', () => {
  it('names the three account states', () => {
    expect(COLLECT_ACCOUNT_LABELS).toEqual({ verified: '인증됨', none: '미인증', blocked: '재인증 필요' });
  });

  it('names the three capture states', () => {
    expect(CAPTURE_STATE_LABELS).toEqual({ none: '없음', unsigned: '서명 전', signed: '서명 완료', deemed: '자동 서명' });
  });

  it('refreshes about every thirty seconds', () => {
    expect(COLLECT_STATUS_REFRESH_MS).toBe(30_000);
  });
});

describe('relativeTime', () => {
  it('steps from just now through minutes and hours to days', () => {
    expect(relativeTime(ago(10_000), NOW)).toBe('방금 전');
    expect(relativeTime(ago(MINUTE), NOW)).toBe('1분 전');
    expect(relativeTime(ago(59 * MINUTE), NOW)).toBe('59분 전');
    expect(relativeTime(ago(HOUR), NOW)).toBe('1시간 전');
    expect(relativeTime(ago(23 * HOUR + 59 * MINUTE), NOW)).toBe('23시간 전');
    expect(relativeTime(ago(24 * HOUR), NOW)).toBe('1일 전');
    expect(relativeTime(ago(9 * 24 * HOUR), NOW)).toBe('9일 전');
  });

  it('treats a time slightly in the future (clock skew) as just now', () => {
    expect(relativeTime(ago(-30_000), NOW)).toBe('방금 전');
  });

  it('gives up on something that is not a time', () => {
    expect(relativeTime('yesterday', NOW)).toBeNull();
  });
});

describe('lastCollectedText', () => {
  it('shows the relative and the absolute Korean time', () => {
    expect(lastCollectedText(ago(3 * HOUR), NOW)).toBe('3시간 전 (2026.12.09 09:00)');
  });

  it('says so when nothing was collected yet or the time is unreadable', () => {
    expect(lastCollectedText(null, NOW)).toBe('아직 없음');
    expect(lastCollectedText('???', NOW)).toBe('아직 없음');
  });
});

describe('lastErrorText', () => {
  it('names each failure reason in Korean with the time', () => {
    const at = '2026-12-09T01:30:00.000Z';

    expect(lastErrorText({ reason: 'LOGIN_FAILED', at })).toBe('로그인 실패 (2026.12.09 10:30)');
    expect(lastErrorText({ reason: 'CARD_NOT_FOUND', at })).toContain('카드를 찾지 못함');
    expect(lastErrorText({ reason: 'SITE_ERROR', at })).toContain('우리카드 사이트 오류');
    expect(lastErrorText({ reason: 'BROWSER_NOT_FOUND', at })).toContain('Chrome 없음');
  });

  it('is empty when the last collection succeeded', () => {
    expect(lastErrorText(null)).toBeNull();
  });
});

describe('captureText', () => {
  it('names the month the capture belongs to', () => {
    expect(captureText('2026-11', 'unsigned', 'target')).toBe('11월 캡처: 서명 전');
    expect(captureText('2026-01', 'none', 'none')).toBe('1월 캡처: 없음');
    expect(captureText('2025-12', 'signed', 'none')).toBe('12월 캡처: 서명 완료');
    expect(captureText('2026-11', 'deemed', 'target')).toBe('11월 캡처: 자동 서명');
  });

  it('does not call a capture late when nobody asked for it yet', () => {
    expect(captureText('2026-11', 'deemed', 'none')).toBe('11월 캡처: 있음 (취합 요청 전)');
    expect(captureText('2026-11', 'deemed', 'others')).toBe('11월 캡처: 있음 (서명 대상 아님)');
  });
});
