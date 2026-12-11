import { describe, expect, it } from 'vitest';
import {
  NEEDS_BALANCE_NOTICE,
  NEEDS_REVERIFY_NOTICE,
  NEEDS_VERIFY_NOTICE,
} from '../../common/welfare-access';
import {
  BUBBLE_LINE_MAX,
  BUBBLE_MAX_LINES,
  bubbleLines,
  CHECKING_HINT,
  LOCK_BUBBLE_TEXTS,
  LOCK_REASONS,
  lockHint,
  NEEDS_TEAM_HINT,
  NEEDS_TEAM_SPACE_HINT,
} from './lock-reason';

describe('lock reasons', () => {
  it('has a hint and a bubble text for every reason', () => {
    for (const reason of LOCK_REASONS) {
      expect(lockHint(reason).length).toBeGreaterThan(0);
      expect(bubbleLines(reason).length).toBeGreaterThan(0);
    }
    expect(Object.keys(LOCK_BUBBLE_TEXTS).sort()).toEqual([...LOCK_REASONS].sort());
  });

  it('keeps the formal hints used for the title and screen readers', () => {
    expect(lockHint('no-team')).toBe(NEEDS_TEAM_HINT);
    expect(lockHint('checking')).toBe(CHECKING_HINT);
    expect(lockHint('not-verified')).toBe(NEEDS_VERIFY_NOTICE);
    expect(lockHint('blocked')).toBe(NEEDS_REVERIFY_NOTICE);
    expect(lockHint('balance-missing')).toBe(NEEDS_BALANCE_NOTICE);
    expect(lockHint('own-balance-missing')).toBe(NEEDS_BALANCE_NOTICE);
    expect(lockHint('no-team-space')).toBe(NEEDS_TEAM_SPACE_HINT);
    expect(NEEDS_TEAM_SPACE_HINT).toBe('팀을 먼저 만들거나 들어가야 합니다');
  });

  it('speaks in the approved words, with the approved line breaks', () => {
    expect(LOCK_BUBBLE_TEXTS).toEqual({
      'no-team': '팀에 들어가야\n쓸 수 있어요.',
      'not-verified': '우리카드 계정을\n먼저 인증해 주세요.',
      blocked: '우리카드 재인증이\n필요해요.',
      'balance-missing': '복후비 관리자가\n전월 잔액을 입력하면\n쓸 수 있어요.',
      'own-balance-missing': '내 전월 잔액을\n먼저 입력해 주세요.',
      checking: '복리후생비 상태를\n확인하고 있어요.',
      'asana-checking': '아사나 상태를\n확인하고 있어요.',
      'asana-no-account': '아사나 계정을\n먼저 등록해 주세요.',
      'asana-reverify': '아사나 재인증이\n필요해요.',
      'mailplug-checking': '메일플러그 상태를\n확인하고 있어요.',
      'mailplug-no-account': '메일플러그 계정을\n먼저 인증해 주세요.',
      'mailplug-reverify': '메일플러그\n재인증이 필요해요.',
      'parking-checking': '주차 상태를\n확인하고 있어요.',
      'parking-no-account': '주차 계정을\n먼저 인증해 주세요.',
      'parking-reverify': '주차 계정\n재인증이 필요해요.',
      'parking-waits-manager': '주차 관리자가\n계정을 인증하면\n쓸 수 있어요.',
      'no-team-space': '팀을 먼저\n만들거나 들어가\n주세요.',
    });
  });

  it.each(LOCK_REASONS)('wraps "%s" into two or three short lines', (reason) => {
    const lines = bubbleLines(reason);

    expect(lines.length).toBeGreaterThanOrEqual(2);
    expect(lines.length).toBeLessThanOrEqual(BUBBLE_MAX_LINES);
    for (const line of lines) {
      expect(line).toBe(line.trim());
      expect(line.length).toBeGreaterThan(0);
      expect([...line].length).toBeLessThanOrEqual(BUBBLE_LINE_MAX);
    }
  });

  it('ends every bubble text in the polite informal style (해요체)', () => {
    for (const reason of LOCK_REASONS) {
      expect(LOCK_BUBBLE_TEXTS[reason]).toMatch(/요\.$/);
      expect(LOCK_BUBBLE_TEXTS[reason]).not.toMatch(/니다/);
    }
  });
});
