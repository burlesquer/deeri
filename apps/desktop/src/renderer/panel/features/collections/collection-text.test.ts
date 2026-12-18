import type { CollectionDto, CollectionMemberDto } from '@deeri/shared';
import { describe, expect, it } from 'vitest';
import {
  collectionCard,
  emptyViewText,
  collectionMemberMeta,
  ENDING_SOON_TEXT,
  isLapsed,
  lapsedStateText,
  listRow,
  listTitle,
  namesText,
  NO_LEDGER_TEXT,
  pastCard,
  pastLedgerNotes,
  recallNotes,
  remainingLabel,
  signCountText,
  signMark,
  signStateText,
  unsignedLine,
} from './collection-text';

const NOW = Date.parse('2026-12-17T07:00:00Z');
const ACTIVE: CollectionDto = {
  id: 'c1',
  scope: '2026-12-14',
  requestedAt: '2026-12-17T01:00:00.000Z',
  deadline: '2026-12-18T08:30:00.000Z',
  state: 'active',
  open: true,
  total: 5,
  signed: 3,
};
const LATE: CollectionDto = { ...ACTIVE, state: 'ended', open: false };
const ALL: CollectionDto = { ...LATE, signed: 5 };
const RECALLED: CollectionDto = { ...ACTIVE, state: 'recalled', open: false, signed: 0 };
const AFTER = Date.parse(ACTIVE.deadline) + 60_000;

describe('signCountText', () => {
  it('counts the signatures, or says everyone signed', () => {
    expect(signCountText(ACTIVE)).toBe('5명 중 3명 서명');
    expect(signCountText(ALL)).toBe('5명 모두 서명');
  });

  it('counts the rest as signed automatically after the deadline', () => {
    expect(signCountText(LATE)).toBe('5명 중 3명 서명 · 자동 서명 2명');
  });
});

describe('namesText', () => {
  it('names up to five people and counts the rest', () => {
    expect(namesText(['은행', '잣송이'])).toBe('은행, 잣송이');
    expect(namesText(['가', '나', '다', '라', '마', '바', '사'])).toBe('가, 나, 다, 라, 마 외 2명');
  });
});

describe('unsignedLine', () => {
  it('counts people who left without signing instead of naming them', () => {
    expect(unsignedLine(['은행'], LATE)).toBe('자동 서명: 은행 · 팀을 나간 1명');
    expect(unsignedLine([], LATE)).toBe('자동 서명: 팀을 나간 2명');
    expect(unsignedLine(['은행', '잣송이'], ACTIVE)).toBe('아직 서명하지 않은 사람: 은행, 잣송이');
  });
});

describe('remainingLabel', () => {
  it('counts down, and stops giving a number once this PC thinks the deadline has passed', () => {
    expect(remainingLabel(ACTIVE.deadline, NOW)).toBe('25시간 남음');
    expect(remainingLabel(ACTIVE.deadline, AFTER)).toBe(ENDING_SOON_TEXT);
    expect(ENDING_SOON_TEXT).toBe('기한이 곧 끝납니다');
  });
});

describe('listTitle', () => {
  it('says which moment the rows under the card are from', () => {
    expect(listTitle(null, 4)).toBe('취합 요청 전 · 4명');
    expect(listTitle(ACTIVE, 4)).toBe('취합 중 · 4명');
    // 마감한 날은 위 카드에 있어 다시 적지 않는다.
    expect(listTitle(LATE, 4)).toBe('취합 완료 · 4명');
    // 회수한 뒤에는 요청하기 전과 같다.
    expect(listTitle(RECALLED, 3)).toBe('취합 요청 전 · 3명');
  });
});

describe('collectionCard', () => {
  const card = (collection: CollectionDto, now = NOW) =>
    collectionCard(collection, {
      who: unsignedLine(['은행', '잣송이'], collection),
      signedNote: '업무를 고친 사람은 서명이 풀립니다.',
      now,
    });

  it('shows who has not signed and the time left while collecting', () => {
    expect(card(ACTIVE)).toEqual({
      mark: 'alert',
      lead: '5명 중 3명 서명 · 25시간 남음',
      notes: ['아직 서명하지 않은 사람: 은행, 잣송이', '12월 17일 10:00 요청 · 기한 12월 18일(금) 17:30'],
    });
  });

  it('stays active without a number when only this PC clock is past the deadline', () => {
    expect(card(ACTIVE, AFTER)).toMatchObject({ mark: 'alert', lead: '5명 중 3명 서명 · 기한이 곧 끝납니다' });
  });

  it('is ready for a new one after the deadline', () => {
    expect(card(LATE, AFTER)).toEqual({
      mark: null,
      lead: '최근 취합 · 12월 18일 마감',
      notes: ['5명 중 3명 서명 · 자동 서명 2명', '「취합 요청」을 누르면 새로 취합합니다.'],
    });
    expect([ACTIVE, LATE, ALL, RECALLED, null].map(isLapsed)).toEqual([false, true, false, false, false]);
  });

  it('then says when someone signed, or that it was automatic', () => {
    expect(lapsedStateText({ status: 'signed', signedAt: '2026-12-17T06:40:00.000Z' })).toBe('12월 17일 서명');
    expect(lapsedStateText({ status: 'deemed', signedAt: null })).toBe('자동 서명');
    expect(lapsedStateText({ status: null, signedAt: null })).toBeNull();
  });

  it('says everyone signed, while more people can still be added', () => {
    expect(card({ ...ALL, open: true })).toEqual({
      mark: 'ok',
      lead: '5명 모두 서명',
      notes: ['업무를 고친 사람은 서명이 풀립니다.', '12월 17일 10:00 요청 · 기한 12월 18일(금) 17:30'],
    });
  });

  it('is the latest one after the deadline, also when everyone signed', () => {
    expect(card({ ...ALL, open: false })).toEqual({
      mark: 'ok',
      lead: '최근 취합 · 12월 18일 마감',
      notes: ['5명 모두 서명', '「취합 요청」을 누르면 새로 취합합니다.'],
    });
  });
});

describe('emptyViewText', () => {
  it('says not signed yet while collecting, and that it is gone otherwise', () => {
    expect(emptyViewText('pending', '없음')).toBe('아직 서명하지 않았습니다.');
    expect(emptyViewText('signed', '없음')).toBe('없음');
    expect(emptyViewText('deemed', '없음')).toBe('없음');
  });
});

describe('a collection whose people all left', () => {
  const EMPTY: CollectionDto = { ...LATE, total: 0, signed: 0 };

  it('does not claim that everyone signed', () => {
    expect(signCountText(EMPTY)).toBe('서명할 사람 없음');
    expect(collectionCard(EMPTY, { who: '', signedNote: null, now: AFTER })).toEqual({
      mark: null,
      lead: '서명할 사람 없음',
      notes: ['요청받은 사람이 남아 있지 않습니다.', '12월 17일 10:00 요청 · 기한 12월 18일(금) 17:30'],
    });
  });

  it('still counts those who left without signing in a past one', () => {
    expect(pastCard({ ...LATE, total: 2, signed: 1 }, [member({})], ['보기만']).notes[0]).toBe('자동 서명: 팀을 나간 1명');
  });
});

describe('recall wording', () => {
  it('warns what a recall erases', () => {
    expect(recallNotes(ACTIVE, '적어 둔 업무는 그대로 남습니다.')).toEqual([
      '이 취합의 서명은 지워지고, 되돌릴 수 없습니다. 적어 둔 업무는 그대로 남습니다.',
    ]);
    expect(recallNotes({ signed: 0 }, '적어 둔 업무는 그대로 남습니다.')[0]).toBe(
      '되돌릴 수 없습니다. 적어 둔 업무는 그대로 남습니다.',
    );
  });
});

describe('listRow', () => {
  it('writes the request time, the scope with the count, and the state', () => {
    expect(listRow(ACTIVE, '12월 14일 ~ 18일')).toEqual({
      title: '12월 17일 10:00 취합',
      meta: '12월 14일 ~ 18일 · 5명 중 3명 서명',
      state: '진행 중',
    });
    expect(listRow(ALL, null)).toMatchObject({ meta: '5명 모두 서명', state: '끝남' });
  });

  it('leaves the count out of a recalled one', () => {
    expect(listRow(RECALLED, '2026년 10월')).toMatchObject({ meta: '2026년 10월', state: '회수됨' });
    expect(listRow(RECALLED, null).meta).toBe('5명에게 요청');
  });
});

const member = (patch: Partial<CollectionMemberDto>): CollectionMemberDto => ({
  userId: 'u1',
  nickname: '솔방울',
  name: null,
  character: { body: 0, hat: 0, face: 0, neck: 0 },
  status: 'signed',
  signedAt: '2026-12-17T06:40:00.000Z',
  left: false,
  ...patch,
});

describe('past collections', () => {
  it('shows the count, who did not sign and what the excel is', () => {
    const members = [member({}), member({ nickname: '은행', status: 'deemed', signedAt: null })];
    expect(pastCard({ ...LATE, total: 2, signed: 1 }, members, ['그때의 장부입니다.'])).toEqual({
      mark: null,
      lead: '2명 중 1명 서명 · 자동 서명 1명',
      notes: ['자동 서명: 은행', '12월 17일 10:00 요청 · 기한 12월 18일(금) 17:30', '그때의 장부입니다.'],
    });
    expect(pastCard({ ...LATE, total: 1, signed: 1 }, [member({})], ['보기만']).notes).toEqual([
      '12월 17일 10:00 요청 · 기한 12월 18일(금) 17:30',
      '보기만',
    ]);
    expect(pastCard({ ...ACTIVE, total: 1, signed: 1 }, [member({})], ['보기만']).notes).not.toContain('보기만');
  });

  it('says what can be downloaded of that time', () => {
    const texts = { note: '그때의 업무입니다.' };
    expect(pastLedgerNotes(['main', 'final'], texts)).toEqual(['그때의 업무입니다.']);
    // 최종 엑셀만 없는 까닭은 꺼진 버튼을 누르면 캐릭터가 말한다.
    expect(pastLedgerNotes(['main'], texts)).toEqual(['그때의 업무입니다.']);
    expect(pastLedgerNotes([], texts)).toEqual([NO_LEDGER_TEXT]);
  });

  it('says a recalled one has no signatures', () => {
    expect(pastCard(RECALLED, [member({ status: 'deemed', signedAt: null })], ['보기만'])).toEqual({
      mark: null,
      lead: '회수된 취합',
      notes: ['서명은 남아 있지 않습니다.', '12월 17일 10:00 요청 · 기한 12월 18일(금) 17:30'],
    });
  });

  it('writes the member line with the count before and the leaving after', () => {
    expect(collectionMemberMeta(member({}), LATE, '자산 3건')).toBe('자산 3건 · 서명 완료 12월 17일');
    expect(collectionMemberMeta(member({ left: true }), LATE, null)).toBe('서명 완료 12월 17일 · 팀을 나감');
    expect(collectionMemberMeta(member({ status: 'deemed', signedAt: null }), LATE, null)).toBe('자동 서명');
    expect(collectionMemberMeta(member({ status: 'deemed', signedAt: null }), RECALLED, null)).toBe('요청을 받음');
  });
});

describe('signStateText and signMark', () => {
  it('names each state and marks it', () => {
    expect(signStateText({ status: 'signed', signedAt: '2026-12-17T06:40:00.000Z' })).toBe('서명 완료 12월 17일');
    expect(signStateText({ status: 'pending', signedAt: null })).toBe('서명 전');
    expect(signStateText({ status: 'pending', signedAt: null, askedAgain: true })).toBe('서명 전 · 다시 요청함');
    expect(signStateText({ status: 'deemed', signedAt: null })).toBe('자동 서명');
    expect([signMark('signed'), signMark('pending'), signMark('deemed'), signMark(null)]).toEqual(['ok', 'alert', null, null]);
  });
});
