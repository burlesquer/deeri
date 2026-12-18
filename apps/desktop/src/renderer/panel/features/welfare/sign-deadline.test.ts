import type { WelfareCaptureDto } from '@deeri/shared';
import { describe, expect, it } from 'vitest';
import { captureCard, dashedKstDateTime, remainingAmount, remainingLabel, remainingText } from './sign-deadline';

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

describe('remainingLabel', () => {
  it('stops giving a number once this PC thinks the deadline has passed', () => {
    expect(remainingLabel(DEADLINE, at('2026-12-09T19:10:00.000Z'))).toBe('41시간 남음');
    expect(remainingLabel(DEADLINE, at(DEADLINE))).toBe('기한이 곧 끝납니다');
  });
});

describe('captureCard', () => {
  const NOW = at('2026-12-09T19:10:00.000Z');
  const COLLECTION: NonNullable<WelfareCaptureDto['collection']> = {
    id: 'c1',
    scope: '2026-11',
    requestedAt: '2026-12-09T00:30:00.000Z',
    deadline: DEADLINE,
    state: 'active',
    open: true,
    total: 5,
    signed: 2,
    signStatus: 'pending',
    askedAgain: false,
  };
  const CAPTURE = { createdAt: '2026-12-08T22:30:00.000Z', signedAt: null, signDeadline: DEADLINE };
  const view = (patch: Partial<WelfareCaptureDto>): WelfareCaptureDto => ({
    month: '2026-11',
    capture: { ...CAPTURE, status: 'unsigned' },
    collection: COLLECTION,
    managerNickname: '도토리',
    hasPrev: true,
    hasNext: false,
    ...patch,
  });

  it('asks for a signature and shows the time left', () => {
    expect(captureCard(view({}), NOW)).toEqual({
      mark: 'alert',
      lead: '서명 필요 · 41시간 남음',
      notes: ['복후비 관리자(도토리)가 취합을 요청했습니다.', '기한 2026-12-11 21:30 · 지나면 자동 서명됩니다.'],
      action: 'sign',
    });
    expect(captureCard(view({}), at('2026-12-11T12:18:00.000Z'))?.lead).toBe('서명 필요 · 12분 남음');
  });

  it('asks again when the manager sent the signature back', () => {
    expect(captureCard(view({ collection: { ...COLLECTION, askedAgain: true } }), NOW)).toMatchObject({
      lead: '다시 서명해 주세요 · 41시간 남음',
      notes: ['앞 서명은 지워졌습니다. 내용을 확인하고 다시 서명해 주세요.', '기한 2026-12-11 21:30 · 지나면 자동 서명됩니다.'],
      action: 'sign',
    });
  });

  it('waits for the request before a signature can be given', () => {
    expect(captureCard(view({ collection: null, capture: { ...CAPTURE, status: 'deemed' } }), NOW)).toEqual({
      mark: null,
      lead: '취합 요청 전',
      notes: ['캡처한 날 2026.12.09', '복후비 관리자(도토리)가 취합을 요청하면 서명할 수 있습니다.'],
      action: 'view',
    });
  });

  it('points at the account when the request came without a capture', () => {
    expect(captureCard(view({ capture: null }), NOW)).toEqual({
      mark: 'alert',
      lead: '캡처가 아직 없습니다 · 41시간 남음',
      notes: ['복후비 관리자(도토리)가 취합을 요청했습니다.', 'Deeri를 켜 두면 캡처가 만들어지고, 그때 서명할 수 있습니다.'],
      action: 'account',
    });
  });

  it('lets the server decide: a PC clock ahead of it does not take signing away', () => {
    expect(captureCard(view({}), at(DEADLINE) + 1)).toMatchObject({ lead: '서명 필요 · 기한이 곧 끝납니다', action: 'sign' });
    expect(captureCard(view({ capture: null }), at(DEADLINE) + 1)).toMatchObject({
      lead: '캡처가 아직 없습니다 · 기한이 곧 끝납니다',
      action: 'account',
    });
  });

  it('shows the deadline as passed once the server says so', () => {
    const deemed = {
      mark: null,
      lead: '자동 서명',
      notes: ['기한(2026-12-11 21:30)까지 서명하지 않아 자동 서명됐습니다.'],
      action: 'view',
    };

    const ended = { ...COLLECTION, state: 'ended', signStatus: 'deemed' } as const;
    expect(captureCard(view({ collection: ended, capture: { ...CAPTURE, status: 'deemed' } }), NOW)).toEqual(deemed);
    expect(captureCard(view({ collection: ended, capture: null }), NOW)).toEqual({ ...deemed, action: null });
  });

  it('does not call a signature automatic when its capture is gone', () => {
    expect(captureCard(view({ collection: { ...COLLECTION, signStatus: 'signed' }, capture: null }), NOW)).toMatchObject({ mark: 'ok', lead: '서명 완료', action: null });
  });

  it('keeps the signed card as it was', () => {
    const capture = { ...CAPTURE, status: 'signed', signedAt: '2026-12-09T01:00:00.000Z' } as const;
    expect(captureCard(view({ capture }), at(DEADLINE) + 1)).toEqual({
      mark: 'ok',
      lead: '서명 완료 2026.12.09',
      notes: ['캡처한 날 2026.12.09', '서명한 캡처는 보기만 할 수 있습니다.'],
      action: 'view',
    });
  });

  it('has nothing to say for a month without a capture or a request', () => {
    expect(captureCard(view({ capture: null, collection: null }), NOW)).toBeNull();
  });
});
