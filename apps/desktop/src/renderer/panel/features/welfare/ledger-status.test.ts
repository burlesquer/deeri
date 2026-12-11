import type { WelfareLedgerStatusDto, WelfareLedgerStatusMemberDto } from '@deeri/shared';
import { describe, expect, it } from 'vitest';
import {
  LEDGER_MEMBERS_PAGE_SIZE,
  LEDGER_STATUS_REFRESH_MS,
  ledgerBlocker,
  ledgerDoneCount,
  ledgerExcludedText,
  ledgerMemberState,
  ledgerProgressText,
  showsLedgerMembers,
} from './ledger-status';

const SIGN_DEADLINE = '2026-12-11T12:30:00.000Z';
const MISSING_DEADLINE = '2026-12-03T03:00:00.000Z'; // 12월 1일 00:00(KST) + 60시간
const NOW = new Date('2026-12-09T19:10:00.000Z').getTime();
const CHARACTER = { type: 'cat', hair: 'short', outfit: 'hoodie', color: 'white' } as unknown as WelfareLedgerStatusMemberDto['character'];

const member = (patch: Partial<WelfareLedgerStatusMemberDto>): WelfareLedgerStatusMemberDto => ({
  userId: 'u1',
  nickname: '디키',
  name: null,
  character: CHARACTER,
  capture: 'signed',
  blocking: false,
  signDeadline: SIGN_DEADLINE,
  ...patch,
});

const status = (patch: Partial<WelfareLedgerStatusDto>): WelfareLedgerStatusDto => ({
  month: '2026-11',
  ready: false,
  missingDeadline: MISSING_DEADLINE,
  members: [member({})],
  excludedNicknames: [],
  ...patch,
});

describe('ledger list settings', () => {
  it('pages the members and refreshes about every thirty seconds', () => {
    expect(LEDGER_MEMBERS_PAGE_SIZE).toBe(5);
    expect(LEDGER_STATUS_REFRESH_MS).toBe(30_000);
  });
});

describe('ledgerDoneCount / ledgerProgressText', () => {
  const members = [
    member({ userId: 'a', capture: 'signed' }),
    member({ userId: 'b', capture: 'deemed' }),
    member({ userId: 'c', capture: 'unsigned', blocking: true }),
    member({ userId: 'd', capture: 'none', blocking: true, signDeadline: null }),
  ];

  it('counts signed and deemed captures as done', () => {
    expect(ledgerDoneCount(members)).toBe(2);
    expect(ledgerProgressText(members)).toBe('서명 4명 중 2명 완료');
    expect(ledgerProgressText([])).toBe('서명 0명 중 0명 완료');
  });
});

describe('ledgerMemberState', () => {
  it('names finished captures', () => {
    expect(ledgerMemberState(member({ capture: 'signed' }), MISSING_DEADLINE, NOW)).toBe('서명 완료');
    expect(ledgerMemberState(member({ capture: 'deemed' }), MISSING_DEADLINE, NOW)).toBe('서명 기한 지남');
  });

  it('shows how long a blocking unsigned capture can still wait', () => {
    expect(ledgerMemberState(member({ capture: 'unsigned', blocking: true }), MISSING_DEADLINE, NOW)).toBe('서명 대기 · 41시간 남음');
  });

  it('says a late unsigned capture does not hold the ledger back', () => {
    expect(ledgerMemberState(member({ capture: 'unsigned', blocking: false }), MISSING_DEADLINE, NOW)).toBe('서명 대기 (장부에는 영향 없음)');
  });

  it('shows when a member without a capture stops being waited for', () => {
    const waiting = member({ capture: 'none', blocking: true, signDeadline: null });
    const early = new Date('2026-12-01T10:00:00.000Z').getTime();

    expect(ledgerMemberState(waiting, MISSING_DEADLINE, early)).toBe('캡처 없음 · 41시간 뒤 제외');
    expect(ledgerMemberState({ ...waiting, blocking: false }, MISSING_DEADLINE, NOW)).toBe('캡처 없음 (기한 지남)');
  });

  it('does not show a finished countdown while the server answer is still on its way', () => {
    const late = new Date('2026-12-12T00:00:00.000Z').getTime();

    expect(ledgerMemberState(member({ capture: 'unsigned', blocking: true }), MISSING_DEADLINE, late)).toBe('서명 기한 지남');
    expect(ledgerMemberState(member({ capture: 'none', blocking: true, signDeadline: null }), MISSING_DEADLINE, late)).toBe(
      '캡처 없음 (기한 지남)',
    );
  });
});

describe('ledgerBlocker', () => {
  it('explains that the running month cannot be downloaded yet', () => {
    expect(ledgerBlocker(status({ month: '2026-12' }), '2026-12')).toBe('이번 달 장부는 다음 달에 받을 수 있습니다.');
  });

  it('explains that nobody would be on the ledger', () => {
    expect(ledgerBlocker(status({ members: [] }), '2026-12')).toBe('장부에 들어갈 팀원이 없습니다.');
  });

  it('says who the ledger is waiting for, or nothing when it is ready', () => {
    const waiting = status({ members: [member({ capture: 'unsigned', blocking: true }), member({ userId: 'u2' })] });

    expect(ledgerBlocker(waiting, '2026-12')).toBe('아직 1명을 기다리고 있습니다.');
    expect(ledgerBlocker(status({ ready: true }), '2026-12')).toBeNull();
  });
});

describe('showsLedgerMembers', () => {
  it('lists the members only for a finished month that is not ready', () => {
    expect(showsLedgerMembers(status({}), '2026-12')).toBe(true);
    expect(showsLedgerMembers(status({ ready: true }), '2026-12')).toBe(false);
    expect(showsLedgerMembers(status({ month: '2026-12' }), '2026-12')).toBe(false);
    expect(showsLedgerMembers(status({ members: [] }), '2026-12')).toBe(false);
  });
});

describe('ledgerExcludedText', () => {
  it('names members left out for a missing previous balance', () => {
    expect(ledgerExcludedText(['홍길동', '김철수'])).toBe('전월 잔액 미입력으로 제외: 홍길동, 김철수');
    expect(ledgerExcludedText(['a', 'b', 'c', 'd', 'e'])).toBe('전월 잔액 미입력으로 제외: a, b, c 외 2명');
    expect(ledgerExcludedText([])).toBeNull();
  });
});
