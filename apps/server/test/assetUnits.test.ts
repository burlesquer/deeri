import { describe, expect, test } from 'vitest';
import { ownerLabelOf } from '../src/features/assets/inventory.js';
import {
  collectionRequestMessage,
  deadlineText,
  escapeSlackText,
  slackConnectedMessage,
} from '../src/features/assets/messages.js';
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
        '서명 기한: 2026년 6월 17일 22:05까지 (지나면 자동 서명)',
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

describe('wording', () => {
  test('the act is called 서명, and a missed deadline is 자동 서명', () => {
    const assetCodes = ['ASSET_SUBMIT_CLOSED', 'ASSET_COLLECTION_ACTIVE'] as const;
    const errors = [...assetCodes, 'WELFARE_CAPTURE_SIGN_CLOSED' as const].map((code) => new AppError(code).message);

    for (const text of [...errors, collectionRequestMessage(0)]) {
      expect(text).toContain('서명');
      expect(text).not.toMatch(/것으로 처리|제출/);
    }
    for (const text of errors) expect(text).not.toContain('확인');
    expect(collectionRequestMessage(0)).toContain('지나면 자동 서명');
  });
});

describe('owner label', () => {
  test('nickname with the real name, nickname alone, or 공용', () => {
    expect(ownerLabelOf({ nickname: '말랑이', name: '홍길동' })).toBe('말랑이 (홍길동)');
    expect(ownerLabelOf({ nickname: '말랑이', name: null })).toBe('말랑이');
    expect(ownerLabelOf(null)).toBe('공용');
  });
});
