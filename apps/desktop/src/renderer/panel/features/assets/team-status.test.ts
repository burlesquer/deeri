import type { AssetCollectionDto, AssetConfirmStatus, AssetTeamMemberDto } from '@deeri/shared';
import { describe, expect, it } from 'vitest';
import { ledgerResultText, memberMark, memberMeta, memberStateText, pastCountText, requestPeople, teamCard, toSignStatus } from './team-status';

const HOUR = 60 * 60 * 1000;
const NOW = Date.parse('2026-12-09T03:00:00Z');
const DEADLINE = new Date(NOW + 41 * HOUR + 60_000).toISOString();
const AFTER = NOW + 42 * HOUR;
const COLLECTION: AssetCollectionDto = {
  id: 'c1',
  scope: '',
  requestedAt: '2026-12-09T00:00:00Z',
  deadline: DEADLINE,
  state: 'active',
  open: true,
  total: 4,
  signed: 3,
  active: true,
};
const ENDED: AssetCollectionDto = { ...COLLECTION, state: 'ended', open: false, active: false };

const member = (status: AssetConfirmStatus | null, patch: Partial<AssetTeamMemberDto> = {}): AssetTeamMemberDto => ({
  userId: `u-${status}`,
  nickname: '준',
  name: '박성준',
  character: { body: 0, hat: 0, face: 0, neck: 0 },
  status,
  confirmedAt: status === 'confirmed' ? '2026-12-09T01:00:00Z' : null,
  askedAgain: false,
  listChanged: false,
  assetCount: 3,
  sharedCount: 0,
  ...patch,
});

describe('memberStateText', () => {
  it('names each status as the server gave it', () => {
    expect(memberStateText(member('confirmed'))).toBe('서명 완료 12월 9일');
    expect(memberStateText(member('pending'))).toBe('서명 전');
    expect(memberStateText(member('deemed'))).toBe('자동 서명');
  });

  it('has nothing to say without a collection or for someone who joined after it', () => {
    expect(memberStateText(member(null))).toBeNull();
  });
});

describe('a list that changed after signing', () => {
  const changed = member('confirmed', { listChanged: true, nickname: '호두' });

  it('is flagged on the row and named on the card', () => {
    expect(memberMeta(changed)).toBe('자산 3건 · 서명 후 내용 바뀜');
    expect(memberMark(changed)).toEqual({ mark: 'alert', alertLabel: '서명 후 내용 바뀜' });
    expect(memberMark(member('confirmed'))).toEqual({ mark: 'ok' });
    const collection: AssetCollectionDto = { ...ENDED, total: 2, signed: 2 };
    expect(teamCard({ collection, members: [member('confirmed'), changed] }, AFTER).notes).toContain('서명 후 내용이 바뀐 사람: 호두');
  });

  it('is not told apart in the dialog: while a collection is open, changing the list undoes the signature', () => {
    expect(requestPeople([changed])).toEqual([
      { userId: 'u-confirmed', nickname: '호두', name: '박성준', status: 'signed', signedAt: '2026-12-09T01:00:00Z' },
    ]);
  });
});

describe('toSignStatus', () => {
  it('translates the older asset wording', () => {
    expect([toSignStatus('confirmed'), toSignStatus('pending'), toSignStatus('deemed'), toSignStatus(null)]).toEqual([
      'signed',
      'pending',
      'deemed',
      null,
    ]);
  });
});

describe('memberMeta', () => {
  it('puts the count first, with the shared part for the asset manager, then the status', () => {
    expect(memberMeta(member('confirmed', { assetCount: 6, sharedCount: 2 }))).toBe('자산 6건 (공용 2건) · 서명 완료 12월 9일');
    expect(memberMeta(member('pending'))).toBe('자산 3건 · 서명 전');
  });

  it('only says when someone signed once a new collection is due, but still flags a changed list', () => {
    const rows = [member('confirmed'), member('deemed'), member('confirmed', { listChanged: true })];
    expect(rows.map((item) => [memberMeta(item, true), memberMark(item, true).mark])).toEqual([
      ['자산 3건 · 12월 9일 서명', null],
      ['자산 3건 · 자동 서명', null],
      ['자산 3건 · 서명 후 내용 바뀜', 'alert'],
    ]);
  });

  it('is only the count when there is no status', () => {
    expect(memberMeta(member(null))).toBe('자산 3건');
  });
});

describe('teamCard', () => {
  const members = [member('confirmed'), member('confirmed'), member('confirmed'), member('pending', { nickname: '은행' })];

  it('names who has not signed and the time left while collecting', () => {
    expect(teamCard({ collection: COLLECTION, members }, NOW)).toEqual({
      mark: 'alert',
      lead: '4명 중 3명 서명 · 41시간 남음',
      notes: ['아직 서명하지 않은 사람: 은행', '12월 9일 09:00 요청 · 기한 12월 11일(금) 05:01'],
    });
  });

  it('does not name members who joined after the request', () => {
    const card = teamCard({ collection: COLLECTION, members: [...members, member(null, { nickname: '새싹' })] }, NOW);
    expect(card.notes[0]).toBe('아직 서명하지 않은 사람: 은행');
  });

  it('says so plainly when there has never been a collection', () => {
    expect(teamCard({ collection: null, members }, NOW)).toEqual({
      mark: null,
      lead: '취합 요청 전',
      notes: [],
    });
  });

  it('is ready for a new one once the deadline has passed', () => {
    const late = [member('confirmed'), member('deemed', { nickname: '은행' })];
    expect(teamCard({ collection: ENDED, members: late }, AFTER)).toMatchObject({
      mark: null,
      lead: '최근 취합 · 12월 11일 마감',
      notes: ['4명 중 3명 서명 · 자동 서명 1명', '「취합 요청」을 누르면 새로 취합합니다.'],
    });
  });

  it('says everyone signed', () => {
    const collection: AssetCollectionDto = { ...ENDED, open: true, total: 1, signed: 1 };
    expect(teamCard({ collection, members: [member('confirmed')] }, NOW)).toMatchObject({ mark: 'ok', lead: '1명 모두 서명' });
  });
});

describe('pastCountText', () => {
  it('counts the list that was signed, and says nothing without one', () => {
    expect(pastCountText({ assetCount: 6, sharedCount: 2 })).toBe('자산 6건 (공용 2건)');
    expect(pastCountText({ assetCount: null, sharedCount: null })).toBeNull();
  });
});

describe('ledgerResultText', () => {
  it('names the saved file, or says the save was cancelled', () => {
    expect(ledgerResultText({ saved: true, fileName: '대장.xlsx' })).toBe('대장.xlsx: 저장했습니다.');
    expect(ledgerResultText({ saved: true, fileName: null })).toBe('저장했습니다.');
    expect(ledgerResultText({ saved: false, fileName: null })).toBe('저장을 취소했습니다.');
  });
});
