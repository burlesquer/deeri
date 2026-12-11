import { describe, expect, test } from 'vitest';
import { ASSET_LIMITS } from '@deeri/shared';
import { ownerLabelOf } from '../src/features/assets/inventory.js';
import {
  collectionRequestMessage,
  deadlineText,
  escapeSlackText,
  slackConnectedMessage,
} from '../src/features/assets/messages.js';
import { confirmStatusOf, CONFIRM_WINDOW_MS, deadlineOf, isActive } from '../src/features/assets/status.js';
import { AppError } from '../src/lib/errors.js';
import { kst } from './helpers/welfare.js';

describe('asset messages', () => {
  const deadline = kst(2026, 6, 17, 22, 5);

  test('deadlineText is written in KST without zero-padded month and day', () => {
    expect(deadlineText(deadline)).toBe('2026년 6월 17일 22:05');
    expect(deadlineText(kst(2026, 12, 1, 0, 0))).toBe('2026년 12월 1일 00:00');
  });

  test('the collection request says what it is, where to open it and by when', () => {
    expect(collectionRequestMessage(deadline)).toBe(
      [
        '📦 자산 취합 요청이 왔습니다.',
        'Deeri 앱 > 자산 > 현황에서 내 자산을 확인하고 서명해 주세요.',
        '서명 기한: 2026년 6월 17일 22:05까지 (기한이 지나면 서명 기한 지남으로 처리됩니다.)',
      ].join('\n'),
    );
  });

  test('the bot test DM names the team', () => {
    expect(slackConnectedMessage('픽셀팀')).toBe('✅ Deeri 자산 알림 봇이 연결됐습니다. (픽셀팀)');
  });

  test('Slack markup in a name is escaped', () => {
    expect(escapeSlackText('<http://a|b> & c')).toBe('&lt;http://a|b&gt; &amp; c');
    expect(slackConnectedMessage('<!channel>')).toContain('(&lt;!channel&gt;)');
  });
});

describe('asset confirm status', () => {
  const requestedAt = kst(2026, 6, 15, 10);
  const deadline = deadlineOf({ requestedAt });

  test('the deadline is the confirm window after the request', () => {
    expect(CONFIRM_WINDOW_MS).toBe(ASSET_LIMITS.submitWindowHours * 60 * 60 * 1000);
    expect(deadline).toBe(kst(2026, 6, 17, 22));
  });

  test('pending turns into deemed exactly at the deadline', () => {
    expect(confirmStatusOf(null, deadline, requestedAt)).toBe('pending');
    expect(confirmStatusOf(null, deadline, deadline - 1)).toBe('pending');
    expect(confirmStatusOf(null, deadline, deadline)).toBe('deemed');
  });

  test('confirmed does not depend on the clock', () => {
    expect(confirmStatusOf(requestedAt + 1, deadline, deadline - 1)).toBe('confirmed');
    expect(confirmStatusOf(requestedAt + 1, deadline, deadline + 1)).toBe('confirmed');
  });

  test('a collection is active while someone is pending', () => {
    expect(isActive(['confirmed', 'pending'])).toBe(true);
    expect(isActive(['confirmed', 'confirmed'])).toBe(false);
    expect(isActive(['confirmed', 'deemed'])).toBe(false);
    // 취합이 없거나 대상이 모두 팀을 떠났으면 기다릴 사람이 없다.
    expect(isActive([])).toBe(false);
  });
});

describe('wording', () => {
  test('the act is called 서명, and the deemed state is never "~한 것으로 처리"', () => {
    const assetCodes = ['ASSET_SUBMIT_CLOSED', 'ASSET_COLLECTION_ACTIVE', 'ASSET_LEDGER_NOT_READY'] as const;
    const errors = [...assetCodes, 'WELFARE_CAPTURE_SIGN_CLOSED' as const].map((code) => new AppError(code).message);

    for (const text of [...errors, collectionRequestMessage(0)]) {
      expect(text).toContain('서명');
      expect(text).not.toMatch(/것으로 처리|제출/);
    }
    for (const text of errors) expect(text).not.toContain('확인');
    expect(collectionRequestMessage(0)).toContain('서명 기한 지남');
    expect(new AppError('WELFARE_CAPTURE_SIGN_CLOSED').message).toContain('서명 기한 지남');
  });
});

describe('owner label', () => {
  test('nickname with the real name, nickname alone, or 공용', () => {
    expect(ownerLabelOf({ nickname: '말랑이', name: '홍길동' })).toBe('말랑이 (홍길동)');
    expect(ownerLabelOf({ nickname: '말랑이', name: null })).toBe('말랑이');
    expect(ownerLabelOf(null)).toBe('공용');
  });
});
