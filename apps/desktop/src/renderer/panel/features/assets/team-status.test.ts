import type { AssetConfirmStatus, AssetTeamMemberDto } from '@deeri/shared';
import { describe, expect, it } from 'vitest';
import {
  ACTIVE_NOTE,
  ENDED_NOTE,
  ledgerResultText,
  memberMeta,
  memberStateText,
  NO_COLLECTION_LEAD,
  NO_COLLECTION_NOTE,
  SEND_CONFIRM_MESSAGE,
  teamCard,
} from './team-status';

const HOUR = 60 * 60 * 1000;
const NOW = Date.parse('2026-12-09T03:00:00Z');
const DEADLINE = new Date(NOW + 41 * HOUR + 60_000).toISOString();
const AFTER = NOW + 42 * HOUR;
const COLLECTION = { id: 'c1', requestedAt: '2026-12-09T00:00:00Z', deadline: DEADLINE, active: true };
const ENDED = { ...COLLECTION, active: false };

const member = (status: AssetConfirmStatus | null, patch: Partial<AssetTeamMemberDto> = {}): AssetTeamMemberDto => ({
  userId: `u-${status}`,
  nickname: '준',
  name: '박성준',
  character: { body: 0, hat: 0, face: 0, neck: 0 },
  status,
  confirmedAt: status === 'confirmed' ? '2026-12-09T01:00:00Z' : null,
  assetCount: 3,
  sharedCount: 0,
  ...patch,
});

describe('memberStateText', () => {
  it('names each status as the server gave it', () => {
    expect(memberStateText(member('confirmed'))).toBe('서명 완료 12월 9일');
    expect(memberStateText(member('pending'))).toBe('서명 전');
    expect(memberStateText(member('deemed'))).toBe('서명 기한 지남');
  });

  it('has nothing to say without a collection or for someone who joined after it', () => {
    expect(memberStateText(member(null))).toBeNull();
  });
});

describe('memberMeta', () => {
  it('puts the count first, with the shared part for the asset manager, then the status', () => {
    expect(memberMeta(member('confirmed', { assetCount: 6, sharedCount: 2 }))).toEqual([
      '자산 6건 (공용 2건)',
      '서명 완료 12월 9일',
    ]);
    expect(memberMeta(member('pending'))).toEqual(['자산 3건', '서명 전']);
  });

  it('is only the count when there is no status', () => {
    expect(memberMeta(member(null))).toEqual(['자산 3건']);
  });
});

describe('teamCard', () => {
  const members = [member('confirmed'), member('confirmed'), member('confirmed'), member('pending')];

  it('counts confirmations and the time left while the collection is active', () => {
    expect(teamCard({ collection: COLLECTION, members }, NOW)).toEqual({
      active: true,
      lead: '12월 9일 취합 · 4명 중 3명 서명 · 41시간 남음',
      note: ACTIVE_NOTE,
    });
  });

  it('leaves out members who joined after the collection was sent', () => {
    const card = teamCard({ collection: COLLECTION, members: [...members, member(null)] }, NOW);

    expect(card.lead).toContain('4명 중 3명 서명');
  });

  it('says so plainly when there has never been a collection', () => {
    expect(teamCard({ collection: null, members }, NOW)).toEqual({
      active: false,
      lead: NO_COLLECTION_LEAD,
      note: NO_COLLECTION_NOTE,
    });
  });

  it('says the collection has ended once the server says so', () => {
    expect(teamCard({ collection: ENDED, members }, NOW)).toEqual({
      active: false,
      lead: '12월 9일 취합이 끝났습니다.',
      note: ENDED_NOTE,
    });
  });

  it('stays active without a number when only this PC clock is past the deadline', () => {
    expect(teamCard({ collection: COLLECTION, members }, AFTER)).toEqual({
      active: true,
      lead: '12월 9일 취합 · 4명 중 3명 서명 · 기한이 곧 끝납니다',
      note: ACTIVE_NOTE,
    });
  });
});

describe('SEND_CONFIRM_MESSAGE', () => {
  it('calls the act signing and names the deemed state', () => {
    expect(SEND_CONFIRM_MESSAGE).toBe(
      '팀원 모두(나 포함)에게 슬랙 DM으로 취합 알림을 보낼까요?\n모두 자산 확인서에 서명해야 합니다. 기한은 보낸 때부터 60시간이고, 지나면 서명 기한 지남으로 처리됩니다.',
    );
    expect(ACTIVE_NOTE).toBe('모두 서명하거나 기한이 지나면 엑셀을 받을 수 있습니다.');
  });
});

describe('ledgerResultText', () => {
  it('names the saved file, or says the save was cancelled', () => {
    expect(ledgerResultText({ saved: true, fileName: '대장.xlsx' })).toBe('대장.xlsx: 저장했습니다.');
    expect(ledgerResultText({ saved: true, fileName: null })).toBe('저장했습니다.');
    expect(ledgerResultText({ saved: false, fileName: null })).toBe('저장을 취소했습니다.');
  });
});
