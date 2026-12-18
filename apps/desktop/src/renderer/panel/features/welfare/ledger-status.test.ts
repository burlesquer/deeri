import type { CollectionDto, WelfareLedgerStatusDto, WelfareLedgerStatusMemberDto } from '@deeri/shared';
import { describe, expect, it } from 'vitest';
import {
  blockingMonth,
  canRequestMonth,
  LEDGER_MEMBERS_PAGE_SIZE,
  LEDGER_STATUS_REFRESH_MS,
  ledgerCard,
  requestWhy,
  ledgerExcludedText,
  ledgerMemberMark,
  ledgerMemberMeta,
  ledgerPhase,
  type LedgerPhase,
  monthPosition,
  noCaptureNote,
  requestPeople,
  startMonth,
} from './ledger-status';

const THIS_MONTH = '2026-12';
const NOW = new Date('2026-12-02T20:00:00.000Z').getTime(); // 12월 3일 05:00(KST)
const CHARACTER = { body: 0, hat: 0, face: 0, neck: 0 };

const COLLECTION: CollectionDto = {
  id: 'c1',
  scope: '2026-11',
  requestedAt: '2026-12-02T01:00:00.000Z',
  deadline: '2026-12-04T13:00:00.000Z',
  state: 'active',
  open: true,
  total: 4,
  signed: 2,
};

const member = (nickname: string, patch: Partial<WelfareLedgerStatusMemberDto> = {}): WelfareLedgerStatusMemberDto => ({
  userId: nickname,
  nickname,
  name: null,
  character: CHARACTER,
  capture: 'deemed',
  hasCapture: true,
  signStatus: null,
  signedAt: null,
  askedAgain: false,
  accountStatus: 'verified',
  lastCollectedAt: '2026-11-29T20:00:00.000Z',
  blocking: false,
  signDeadline: null,
  ...patch,
});
const NONE = { capture: 'none', hasCapture: false } as const;
const SIGNED = { capture: 'signed', signStatus: 'signed', signedAt: '2026-12-02T03:00:00.000Z' } as const;

const status = (patch: Partial<WelfareLedgerStatusDto> = {}): WelfareLedgerStatusDto => ({
  month: '2026-11',
  ready: true,
  collection: null,
  activeMonth: null,
  missingDeadline: '2026-11-30T15:00:00.000Z',
  members: [member('도토리')],
  excludedNicknames: [],
  ...patch,
});

const before = [member('도토리'), member('호두'), member('밤톨'), member('은행', { ...NONE, accountStatus: 'blocked' }), member('잣송이', NONE)];
const during = [
  member('도토리', SIGNED),
  member('호두', SIGNED),
  member('밤톨', { capture: 'unsigned', signStatus: 'pending' }),
  member('은행', { capture: 'unsigned', signStatus: 'pending' }),
  member('잣송이', NONE),
];

describe('ledger list settings', () => {
  it('pages the members and refreshes about every thirty seconds', () => {
    expect(LEDGER_MEMBERS_PAGE_SIZE).toBe(5);
    expect(LEDGER_STATUS_REFRESH_MS).toBe(30_000);
  });
});

describe('monthPosition', () => {
  it('says how far back the month is', () => {
    expect(monthPosition('2026-12', THIS_MONTH)).toBe('이번 달');
    expect(monthPosition('2026-11', THIS_MONTH)).toBe('지난달');
    expect(monthPosition('2025-12', THIS_MONTH)).toBe('12달 전');
  });
});

describe('ledgerMemberMeta / ledgerMemberMark', () => {
  const rows = (members: readonly WelfareLedgerStatusMemberDto[], phase: LedgerPhase) =>
    members.map((item) => [ledgerMemberMeta(item, phase), ledgerMemberMark(item, phase)]);

  it('knows where the month stands', () => {
    const ended = { ...COLLECTION, state: 'ended', open: false } as const;
    const phases = [null, COLLECTION, ended, { ...ended, signed: 4 }].map((collection) => ledgerPhase({ collection }));
    expect(phases).toEqual(['before', 'asked', 'lapsed', 'asked']);
  });

  it('shows who has a capture before the request', () => {
    expect(rows(before, 'before')).toEqual([
      ['캡처 있음', null],
      ['캡처 있음', null],
      ['캡처 있음', null],
      ['캡처 없음', 'alert'],
      ['캡처 없음', 'alert'],
    ]);
  });

  it('shows the signatures while collecting', () => {
    expect(rows(during, 'asked')).toEqual([
      ['서명 완료 12월 2일', 'ok'],
      ['서명 완료 12월 2일', 'ok'],
      ['서명 전', 'alert'],
      ['서명 전', 'alert'],
      ['캡처 없음', 'alert'],
    ]);
  });

  it('keeps a capture signed the old way as signed before any request', () => {
    const signed = member('도토리', { ...SIGNED, signStatus: null });
    expect(rows([signed], 'before')).toEqual([['서명 완료 12월 2일', 'ok']]);
  });

  it('tells who was asked again and who was not asked yet', () => {
    expect(rows([member('은행', { signStatus: 'pending', askedAgain: true })], 'asked')).toEqual([['서명 전 · 다시 요청함', 'alert']]);
    expect(rows([member('은행')], 'asked')).toEqual([['캡처 있음 · 요청 전', null]]);
  });

  it('goes back to the captures once a new collection is due', () => {
    const lapsed = [member('도토리', SIGNED), member('은행', { signStatus: 'deemed' }), member('잣송이', NONE)];
    expect(rows(lapsed, 'lapsed')).toEqual([
      ['캡처 있음 · 12월 2일 서명', null],
      ['캡처 있음 · 자동 서명', null],
      ['캡처 없음', 'alert'],
    ]);
  });
});

describe('ledgerCard', () => {
  it('counts the captures before the request', () => {
    expect(ledgerCard(status({ members: before }), THIS_MONTH, NOW)).toEqual({
      mark: null,
      lead: '취합 요청 전 · 5명 중 3명 캡처 있음',
      notes: ['캡처가 없는 사람: 은행, 잣송이', '캡처가 있는 사람만 요청할 수 있습니다. 캡처는 각자 PC에서 Deeri를 켜 두면 만들어집니다.'],
    });
    expect(ledgerCard(status(), THIS_MONTH, NOW).notes).toEqual(['모두 캡처가 있습니다.']);
  });

  it('separates people who can sign from people without a capture', () => {
    expect(ledgerCard(status({ ready: false, collection: COLLECTION, members: during }), THIS_MONTH, NOW)).toEqual({
      mark: 'alert',
      lead: '4명 중 2명 서명 · 41시간 남음',
      notes: ['서명 전: 밤톨, 은행 · 캡처 없음: 잣송이', '12월 2일 10:00 요청 · 기한 12월 4일(금) 22:00'],
    });
  });

  it('is ready for a new one after the deadline', () => {
    const members = during.map((item) => (item.signStatus === 'pending' ? { ...item, signStatus: 'deemed' as const } : item));
    expect(ledgerCard(status({ collection: { ...COLLECTION, state: 'ended', open: false }, members }), THIS_MONTH, NOW)).toEqual({
      mark: null,
      lead: '최근 취합 · 12월 4일 마감',
      notes: ['4명 중 2명 서명 · 자동 서명 2명', '「취합 요청」을 누르면 새로 취합합니다.'],
    });
  });

  it('counts targets who are no longer on the ledger', () => {
    const card = ledgerCard(status({ collection: COLLECTION, members: during.slice(0, 3) }), THIS_MONTH, NOW);
    expect(card.notes[0]).toBe('서명 전: 밤톨 · 장부에서 빠진 1명');
  });

  it('does not promise a capture for a month that is too old to get one', () => {
    const TOO_OLD = '캡처는 지난달 것만 새로 만들 수 있어, 이 달의 캡처는 더 생기지 않습니다.';
    const card = ledgerCard(status({ month: '2026-10', members: before }), THIS_MONTH, NOW);
    expect(card.notes[1]).toBe(`캡처가 있는 사람만 요청할 수 있습니다. ${TOO_OLD}`);
    expect(noCaptureNote('2026-10', THIS_MONTH)).toBe(TOO_OLD);
    expect(noCaptureNote('2026-11', THIS_MONTH)).toBe('캡처가 만들어지면 기한 안에 같은 취합에 더해 요청할 수 있습니다.');
  });

  it('names people who have a capture but were not asked', () => {
    const card = ledgerCard(status({ collection: COLLECTION, members: [...during.slice(0, 4), member('새싹')] }), THIS_MONTH, NOW);
    expect(card.notes[0]).toBe('서명 전: 밤톨, 은행 · 요청 전: 새싹');
  });

  it('explains months that cannot be collected', () => {
    expect(ledgerCard(status({ month: THIS_MONTH, ready: false }), THIS_MONTH, NOW)).toEqual({
      mark: null,
      lead: '취합 요청 전',
      notes: ['이번 달은 다음 달부터 취합할 수 있습니다.'],
    });
    expect(ledgerCard(status({ ready: false, members: [] }), THIS_MONTH, NOW).lead).toBe('장부에 들어갈 팀원이 없습니다');
  });
});

describe('canRequestMonth', () => {
  it('allows only finished months with someone on the ledger', () => {
    expect(canRequestMonth(status(), THIS_MONTH)).toBe(true);
    expect(canRequestMonth(status({ month: THIS_MONTH }), THIS_MONTH)).toBe(false);
    expect(canRequestMonth(status({ members: [] }), THIS_MONTH)).toBe(false);
  });
});

describe('one month at a time', () => {
  const october = { ...COLLECTION, scope: '2026-10' };

  it('blocks a new collection while another month is being collected, and says which', () => {
    const november = status({ activeMonth: '2026-10' });
    expect(blockingMonth(november)).toBe('2026-10');
    expect(canRequestMonth(november, THIS_MONTH)).toBe(false);
    expect(ledgerCard(november, THIS_MONTH, NOW)).toEqual({
      mark: null,
      lead: '10월 취합이 진행 중입니다',
      notes: [],
    });
    // 요청할 수 없는 까닭은 꺼진 버튼을 누르면 캐릭터가 말한다.
    expect(requestWhy(november, THIS_MONTH)).toBe('10월 취합이\n끝나야 해요.');
    expect(requestWhy(status({ month: THIS_MONTH }), THIS_MONTH)).toBe('이번 달은 다음 달부터\n취합할 수 있어요.');
    expect(requestWhy(status(), THIS_MONTH)).toBeUndefined();
  });

  it('still allows asking again inside the collection of that month', () => {
    expect(canRequestMonth(status({ collection: COLLECTION, activeMonth: '2026-11' }), THIS_MONTH)).toBe(true);
    const signed = { ...COLLECTION, state: 'ended', open: true } as const;
    expect(canRequestMonth(status({ collection: signed, activeMonth: '2026-10' }), THIS_MONTH)).toBe(true);
  });

  it('opens at the month being collected, or last month', () => {
    expect(startMonth([october], '2026-11')).toBe('2026-10');
    expect(startMonth([{ ...october, state: 'ended', open: false }], '2026-11')).toBe('2026-11');
    expect(startMonth([], '2026-11')).toBe('2026-11');
  });
});

describe('requestPeople', () => {
  it('tells who has no capture, and nothing more about it', () => {
    expect(requestPeople([member('도토리', SIGNED), member('잣송이', NONE)])).toMatchObject([
      { userId: '도토리', status: 'signed', noCapture: false },
      { userId: '잣송이', status: null, noCapture: true },
    ]);
  });
});

describe('ledgerExcludedText', () => {
  it('names members left out for a missing previous balance', () => {
    expect(ledgerExcludedText(['홍길동', '김철수'])).toBe('그달 전월 잔액이 없어 제외: 홍길동, 김철수');
    expect(ledgerExcludedText(['a', 'b', 'c', 'd', 'e'])).toBe('그달 전월 잔액이 없어 제외: a, b, c 외 2명');
    expect(ledgerExcludedText([])).toBeNull();
  });
});
