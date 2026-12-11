import { describe, expect, it } from 'vitest';
import { captureCard, dashedKstDateTime, effectiveCaptureStatus, remainingAmount, remainingText } from './sign-deadline';

const DEADLINE = '2026-12-11T12:30:00.000Z'; // 한국 시간 2026-12-11 21:30
const at = (iso: string): number => new Date(iso).getTime();

describe('remainingAmount', () => {
  it('counts whole hours while an hour or more is left', () => {
    expect(remainingAmount(DEADLINE, at('2026-12-09T19:10:00.000Z'))).toBe('41시간');
    expect(remainingAmount(DEADLINE, at('2026-12-11T11:30:00.000Z'))).toBe('1시간');
  });

  it('counts minutes, rounded up, under one hour', () => {
    expect(remainingAmount(DEADLINE, at('2026-12-11T11:30:01.000Z'))).toBe('60분');
    expect(remainingAmount(DEADLINE, at('2026-12-11T12:18:00.000Z'))).toBe('12분');
    expect(remainingAmount(DEADLINE, at('2026-12-11T12:29:50.000Z'))).toBe('1분');
  });

  it('has nothing left at or after the deadline, or when the deadline cannot be read', () => {
    expect(remainingAmount(DEADLINE, at(DEADLINE))).toBeNull();
    expect(remainingAmount(DEADLINE, at('2026-12-12T00:00:00.000Z'))).toBeNull();
    expect(remainingAmount('soon', at(DEADLINE))).toBeNull();
  });
});

describe('remainingText', () => {
  it('adds 남음', () => {
    expect(remainingText(DEADLINE, at('2026-12-09T19:10:00.000Z'))).toBe('41시간 남음');
    expect(remainingText(DEADLINE, at(DEADLINE))).toBeNull();
  });
});

describe('dashedKstDateTime', () => {
  it('writes the deadline in Korean time as YYYY-MM-DD HH:mm', () => {
    expect(dashedKstDateTime(DEADLINE)).toBe('2026-12-11 21:30');
    expect(dashedKstDateTime('2026-12-31T16:05:00.000Z')).toBe('2027-01-01 01:05');
    expect(dashedKstDateTime('soon')).toBe('-');
  });
});

describe('effectiveCaptureStatus', () => {
  it('turns an unsigned capture into a deemed one once the deadline passes', () => {
    expect(effectiveCaptureStatus({ status: 'unsigned', signDeadline: DEADLINE }, at(DEADLINE) - 1)).toBe('unsigned');
    expect(effectiveCaptureStatus({ status: 'unsigned', signDeadline: DEADLINE }, at(DEADLINE))).toBe('deemed');
  });

  it('never changes a signed or deemed capture', () => {
    expect(effectiveCaptureStatus({ status: 'signed', signDeadline: DEADLINE }, at(DEADLINE) + 1)).toBe('signed');
    expect(effectiveCaptureStatus({ status: 'deemed', signDeadline: DEADLINE }, 0)).toBe('deemed');
  });
});

describe('captureCard', () => {
  const base = { createdAt: '2026-12-08T22:30:00.000Z', signedAt: null, signDeadline: DEADLINE };

  it('asks for a signature and shows the time left', () => {
    expect(captureCard({ ...base, status: 'unsigned' }, at('2026-12-09T19:10:00.000Z'))).toEqual({
      status: 'unsigned',
      lead: '서명 필요 · 41시간 남음',
      notes: ['기한 2026-12-11 21:30 · 기한이 지나면 서명 기한 지남으로 처리됩니다.'],
      button: '열어서 서명하기',
    });
    expect(captureCard({ ...base, status: 'unsigned' }, at('2026-12-11T12:18:00.000Z')).lead).toBe('서명 필요 · 12분 남음');
  });

  it('flips to deemed at the deadline without waiting for the server', () => {
    const deemed = {
      status: 'deemed',
      lead: '서명 기한 지남',
      notes: ['기한(2026-12-11 21:30)까지 서명하지 않았습니다.'],
      button: '크게 보기',
    };

    expect(captureCard({ ...base, status: 'unsigned' }, at(DEADLINE))).toEqual(deemed);
    expect(captureCard({ ...base, status: 'deemed' }, at('2026-12-20T00:00:00.000Z'))).toEqual(deemed);
  });

  it('keeps the signed card as it was', () => {
    expect(captureCard({ ...base, status: 'signed', signedAt: '2026-12-09T01:00:00.000Z' }, at(DEADLINE) + 1)).toEqual({
      status: 'signed',
      lead: '서명 완료 2026.12.09',
      notes: ['캡처한 날 2026.12.09', '서명한 캡처는 보기만 할 수 있습니다.'],
      button: '크게 보기',
    });
  });
});
