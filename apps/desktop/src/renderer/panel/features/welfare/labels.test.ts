import { describe, expect, it } from 'vitest';
import {
  ADMIN_MEMBERS_PAGE_SIZE,
  ZERO_BALANCES_DETAILS,
  canZeroBalances,
  ALARM_OPTIONS,
  DAY_ITEMS_PAGE_SIZE,
  excludedNamesText,
  ledgerResultText,
  memberVerifyLabel,
  needsPrevBalance,
  slackErrorWarning,
  slackModeLabel,
  transactionPageSizes,
  withAlarm,
} from './labels';

describe('zeroing every previous balance', () => {
  it('is offered only when someone has verified', () => {
    expect(canZeroBalances([{ verified: false }, { verified: true }])).toBe(true);
    expect(canZeroBalances([{ verified: false }])).toBe(false);
    expect(canZeroBalances([])).toBe(false);
  });

  it('warns that entered amounts are overwritten', () => {
    expect(ZERO_BALANCES_DETAILS.join(' ')).toContain('이미 넣어 둔 금액도 0원');
  });
});

describe('page sizes', () => {
  it('shows fewer rows of the full list while new items are waiting above it', () => {
    const withNew = transactionPageSizes(true);
    const withoutNew = transactionPageSizes(false);

    expect(withNew.items).toBeLessThan(withoutNew.items);
    expect(withNew.newItems + withNew.items).toBeLessThanOrEqual(withoutNew.items);
  });

  it('keeps every list to a handful of rows so the panel never scrolls', () => {
    for (const size of [transactionPageSizes(false).items, DAY_ITEMS_PAGE_SIZE, ADMIN_MEMBERS_PAGE_SIZE]) {
      expect(size).toBeGreaterThan(0);
      expect(size).toBeLessThanOrEqual(10);
    }
  });
});

describe('alarms', () => {
  it('offers the three alarms in order with their descriptions', () => {
    expect(ALARM_OPTIONS.map((option) => [option.key, option.label])).toEqual([
      ['briefing', '아침 브리핑'],
      ['newItems', '신규 내역'],
      ['capture', '캡처'],
    ]);
    expect(ALARM_OPTIONS.every((option) => option.description.endsWith('DM'))).toBe(true);
  });

  it('changes one alarm without touching the others or the original', () => {
    const before = { briefing: true, newItems: false, capture: true };

    expect(withAlarm(before, 'newItems', true)).toEqual({ briefing: true, newItems: true, capture: true });
    expect(withAlarm(before, 'briefing', false)).toEqual({ briefing: false, newItems: false, capture: true });
    expect(before).toEqual({ briefing: true, newItems: false, capture: true });
  });
});

describe('admin members', () => {
  it('labels verification with its date, or as not verified', () => {
    expect(memberVerifyLabel({ verified: true, verifiedAt: '2026-12-01T03:00:00.000Z' })).toBe('인증 2026.12.01');
    expect(memberVerifyLabel({ verified: false, verifiedAt: null })).toBe('미인증');
  });

  it('flags only verified members without a previous balance, treating zero as entered', () => {
    expect(needsPrevBalance({ verified: true, prevBalance: null })).toBe(true);
    expect(needsPrevBalance({ verified: true, prevBalance: 0 })).toBe(false);
    expect(needsPrevBalance({ verified: true, prevBalance: 12000 })).toBe(false);
    expect(needsPrevBalance({ verified: true, prevBalance: -12300 })).toBe(false);
    expect(needsPrevBalance({ verified: false, prevBalance: null })).toBe(false);
  });
});

describe('slack bot', () => {
  it('names the mode in use', () => {
    expect(slackModeLabel({ mode: 'default' })).toBe('기본 봇 (TMT 봇)');
    expect(slackModeLabel({ mode: 'custom' })).toBe('팀 봇');
  });

  it('turns a delivery error into a warning that asks to verify again', () => {
    expect(slackErrorWarning('token_revoked')).toBe('이 봇으로 알림을 보내지 못했습니다: token_revoked; 재인증해 주세요.');
  });
});

describe('ledger result', () => {
  const saved = { saved: true, fileName: '2026년_12월_디자인팀_복리후생비.xlsx', includedCount: 3, excludedNicknames: [] };

  it('says how many people were saved', () => {
    expect(ledgerResultText(saved)).toBe('3명 저장됨');
  });

  it('names who was left out for a missing previous balance', () => {
    expect(ledgerResultText({ ...saved, excludedNicknames: ['홍길동', '김철수'] })).toBe(
      '3명 저장됨 · 전월 잔액 미입력으로 제외: 홍길동, 김철수',
    );
  });

  it('truncates a long list of names', () => {
    expect(excludedNamesText(['가', '나', '다'])).toBe('가, 나, 다');
    expect(excludedNamesText(['가', '나', '다', '라', '마'])).toBe('가, 나, 다 외 2명');
  });

  it('reports a cancelled save without counts', () => {
    expect(ledgerResultText({ saved: false, fileName: null, includedCount: 0, excludedNicknames: [] })).toBe('저장을 취소했습니다.');
  });
});
