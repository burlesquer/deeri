import type { AssetCollectionDto, AssetOverviewDto } from '@deeri/shared';
import { describe, expect, it } from 'vitest';
import {
  CONFIRMED_ACTIVE_NOTE,
  CONFIRMED_ENDED_NOTE,
  deadlinePassedLocally,
  pastStatusCard,
  statusCard,
} from './status-card';

const HOUR = 60 * 60 * 1000;
const NOW = Date.parse('2026-12-09T03:00:00Z');
// 한국 시간 2026-12-11 21:30
const DEADLINE = '2026-12-11T12:30:00Z';
const LEFT_HOURS = Math.floor((Date.parse(DEADLINE) - NOW) / HOUR);
const AFTER = Date.parse(DEADLINE) + HOUR;
const COLLECTION: AssetCollectionDto = {
  id: 'c1',
  scope: '',
  requestedAt: '2026-12-09T00:00:00Z',
  deadline: DEADLINE,
  state: 'active',
  open: true,
  total: 5,
  signed: 3,
  active: true,
};
const ENDED: AssetCollectionDto = { ...COLLECTION, state: 'ended', open: false, active: false };
/** 모두 서명했고 기한은 남았다 */
const ALL_SIGNED: AssetCollectionDto = { ...ENDED, open: true };

const overview = (patch: Partial<AssetOverviewDto> = {}): AssetOverviewDto => ({
  isManager: false,
  managerNickname: '바기',
  collection: COLLECTION,
  myStatus: 'pending',
  confirmedAt: null,
  askedAgain: false,
  badge: true,
  ...patch,
});
const CONFIRMED = { myStatus: 'confirmed', confirmedAt: '2026-12-09T01:00:00Z', badge: false } as const;

describe('deadlinePassedLocally', () => {
  it('is true only when the screen passes the deadline before the server says so', () => {
    expect(deadlinePassedLocally(COLLECTION, NOW)).toBe(false);
    expect(deadlinePassedLocally(COLLECTION, AFTER)).toBe(true);
    expect(deadlinePassedLocally(ALL_SIGNED, AFTER)).toBe(true);
    expect(deadlinePassedLocally(ENDED, AFTER)).toBe(false);
    expect(deadlinePassedLocally(null, AFTER)).toBe(false);
  });
});

describe('statusCard', () => {
  it('asks a pending member to sign: time left, who asked, the deadline and the button that opens the sheet', () => {
    expect(statusCard(overview(), NOW)).toEqual({
      status: 'pending',
      lead: `서명 필요 · ${LEFT_HOURS}시간 남음`,
      notes: [
        '자산 관리자(바기)가 취합을 요청했습니다. 아래 목록을 지금 상태로 맞춘 뒤 서명해 주세요.',
        '기한 2026-12-11 21:30 · 지나면 자동 서명됩니다.',
      ],
      button: '열어서 서명하기',
    });
  });

  it('lets a signed member look at the sheet, and warns that editing undoes the signature while active', () => {
    expect(statusCard(overview(CONFIRMED), NOW)).toEqual({
      status: 'confirmed',
      lead: '서명 완료 · 12월 9일 10:00',
      notes: [CONFIRMED_ACTIVE_NOTE],
      button: '크게 보기',
    });
    expect(CONFIRMED_ACTIVE_NOTE).toBe('기한 전에 자산을 고치면 서명이 풀리고, 다시 서명하면 됩니다.');
  });

  it('still warns when everyone signed before the deadline', () => {
    expect(statusCard(overview({ ...CONFIRMED, collection: ALL_SIGNED }), NOW)?.notes).toEqual([CONFIRMED_ACTIVE_NOTE]);
  });

  it('asks again when the manager sent the signature back', () => {
    const card = statusCard(overview({ askedAgain: true }), NOW);
    expect(card?.lead).toBe(`다시 서명해 주세요 · ${LEFT_HOURS}시간 남음`);
    expect(card?.notes[0]).toBe('앞 서명은 지워졌습니다. 내용을 확인하고 다시 서명해 주세요.');
  });

  it('keeps the signed card after the collection ended, without the warning', () => {
    expect(statusCard(overview({ ...CONFIRMED, collection: ENDED }), AFTER)).toEqual({
      status: 'confirmed',
      lead: '서명 완료 · 12월 9일 10:00',
      notes: [CONFIRMED_ENDED_NOTE],
      button: '크게 보기',
    });
    expect(CONFIRMED_ENDED_NOTE).toBe('서명한 목록은 「크게 보기」에서 볼 수 있습니다.');
  });

  it('names the deemed state "자동 서명" with the deadline, and opens the list kept then', () => {
    expect(statusCard(overview({ collection: ENDED, myStatus: 'deemed', badge: false }), AFTER)).toEqual({
      status: 'deemed',
      lead: '자동 서명',
      notes: ['기한(2026-12-11 21:30)까지 서명하지 않아 자동 서명됐습니다.'],
      button: '크게 보기',
    });
  });

  it('shows nothing when there is no collection or the user joined after it', () => {
    expect(statusCard(overview({ collection: null, myStatus: null }), NOW)).toBeNull();
    expect(statusCard(overview({ myStatus: null }), NOW)).toBeNull();
    expect(statusCard(overview({ collection: ENDED, myStatus: null }), NOW)).toBeNull();
  });

  it('keeps the sign card while the server says pending, even when this PC clock is past the deadline', () => {
    expect(statusCard(overview(), AFTER)).toMatchObject({
      status: 'pending',
      lead: '서명 필요 · 기한이 곧 끝납니다',
      button: '열어서 서명하기',
    });
  });

  it('does not offer signing once the server ended the collection, even if my status still reads pending', () => {
    expect(statusCard(overview({ collection: ENDED }), NOW)).toMatchObject({ status: 'deemed' });
  });
});

describe('pastStatusCard', () => {
  const past = { status: 'signed', signedAt: '2026-09-08T01:00:00Z', deadline: '2026-09-11T08:00:00Z' } as const;

  it('looks the same whether it was signed or signed automatically', () => {
    const same = { status: 'confirmed', notes: [], button: '크게 보기' };
    expect(pastStatusCard(past, true)).toEqual({ ...same, lead: '서명 완료 · 9월 8일 10:00' });
    expect(pastStatusCard({ ...past, status: 'deemed', signedAt: null }, true)).toEqual({ ...same, lead: '자동 서명 · 9월 11일 17:00' });
  });

  it('has nothing to open when no list was kept', () => {
    expect(pastStatusCard(past, false).button).toBeNull();
  });
});
