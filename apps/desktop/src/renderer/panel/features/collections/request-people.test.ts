import { describe, expect, it } from 'vitest';
import {
  blockedFirst,
  filterOptions,
  filterPeople,
  isPicked,
  personState,
  pickAllLabel,
  requestedText,
  requestLabel,
  requestNotes,
  requestTargets,
  skipNotice,
  withPick,
  type Picks,
  type RequestPerson,
} from './request-people';

const NONE: Picks = new Map();
const person = (userId: string, patch: Partial<RequestPerson> = {}): RequestPerson => ({
  userId,
  nickname: userId,
  name: null,
  status: 'signed',
  signedAt: '2026-12-17T06:40:00.000Z',
  ...patch,
});
const signed = person('호두');
const pending = person('은행', { status: 'pending', signedAt: null });
const missed = person('잣송이', { status: 'deemed', signedAt: null });
const joined = person('새싹', { status: null, signedAt: null });
const blocked = person('솔방울', { status: null, signedAt: null, noCapture: true });
const AUTO = '슬랙 DM으로 알리고, 기한이 지나면 자동 서명됩니다.';
const names = (people: readonly RequestPerson[]) => people.map(({ nickname }) => nickname);

describe('who is picked', () => {
  it('starts with those who have not signed while a collection is open', () => {
    expect([signed, pending, joined].map((item) => isPicked(item, NONE, true))).toEqual([false, true, true]);
  });

  it('starts with everyone for a new collection', () => {
    expect([signed, missed, joined].map((item) => isPicked(item, NONE, false))).toEqual([true, true, true]);
  });

  it('never picks someone without a capture, not even by hand', () => {
    expect(isPicked(blocked, NONE, false)).toBe(false);
    expect(isPicked(blocked, withPick(NONE, ['솔방울'], true), true)).toBe(false);
  });

  it('lets go of someone who signs while the dialog is open, unless they were picked by hand', () => {
    const nowSigned = { ...pending, status: 'signed' as const };
    expect(isPicked(nowSigned, NONE, true)).toBe(false);
    expect(isPicked(nowSigned, withPick(NONE, ['은행'], true), true)).toBe(true);
  });

  it('keeps earlier picks, and the last one wins', () => {
    const picks = withPick(withPick(NONE, ['호두', '은행'], true), ['은행'], false);
    expect([signed, pending].map((item) => isPicked(item, picks, true))).toEqual([true, false]);
    expect(NONE.size).toBe(0);
  });

  it('tells the server whose signature is knowingly given up', () => {
    const picks = withPick(NONE, ['호두'], true);
    expect(requestTargets([signed, pending, blocked], picks, true)).toEqual({ userIds: ['호두', '은행'], resign: ['호두'] });
    expect(requestTargets([signed, missed], NONE, false)).toEqual({ userIds: ['호두', '잣송이'], resign: [] });
  });
});

describe('the filter', () => {
  const people = [signed, pending, joined, blocked];

  it('splits by signature while a collection is open', () => {
    expect(filterOptions(people, true).map(({ label }) => label)).toEqual(['전체 4', '서명 전 2', '서명함 1', '캡처 없음 1']);
    expect(filterOptions([signed, pending], true).map(({ label }) => label)).toEqual(['전체 2', '서명 전 1', '서명함 1']);
    expect(names(filterPeople(people, 'unsigned'))).toEqual(['은행', '새싹']);
    expect(names(filterPeople(people, 'signed'))).toEqual(['호두']);
    expect(names(filterPeople(people, 'noCapture'))).toEqual(['솔방울']);
    expect(filterPeople(people, 'all')).toHaveLength(4);
  });

  it('is only about captures for a new collection, and gone when there is nothing to split', () => {
    expect(filterOptions(people, false).map(({ label }) => label)).toEqual(['전체 4', '캡처 없음 1']);
    expect(filterOptions([signed, joined], false)).toEqual([]);
  });

  it('puts people without a capture on top', () => {
    expect(names(blockedFirst(people))).toEqual(['솔방울', '호두', '은행', '새싹']);
  });

  it('names the checkbox after what it really picks', () => {
    expect(pickAllLabel(people, 2)).toBe('캡처 있는 사람 · 3명 중 2명');
    expect(pickAllLabel([signed, pending], 1)).toBe('모두 선택 · 2명 중 1명');
  });
});

describe('personState', () => {
  it('only tells signed from not signed, and no capture', () => {
    expect([signed, pending, joined, blocked].map((item) => personState(item, true))).toEqual([
      '12월 17일 서명',
      '서명 전',
      '서명 전',
      '캡처 없음 · 요청 불가',
    ]);
  });

  it('leaves the previous signatures out of a new collection', () => {
    expect([signed, missed, blocked].map((item) => personState(item, false))).toEqual([null, null, '캡처 없음 · 요청 불가']);
  });
});

describe('requestNotes', () => {
  it('says what happens to the signatures of an open collection', () => {
    expect(requestNotes([joined, pending], NONE, true)).toEqual([AUTO]);
    expect(requestNotes([signed, pending], NONE, true)).toEqual(['고르지 않은 사람은 지금 상태 그대로입니다.', AUTO]);
    expect(requestNotes([signed, pending], withPick(NONE, ['호두'], true), true)).toEqual([
      '이미 서명한 1명은 앞 서명이 지워지고 다시 서명해야 합니다.',
      AUTO,
    ]);
  });

  it('says who is not part of a new collection', () => {
    expect(requestNotes([signed, missed], NONE, false)).toEqual([AUTO]);
    expect(requestNotes([signed, missed, blocked], withPick(NONE, ['호두'], false), false)).toEqual([
      '고르지 않은 1명은 이번 취합에 들어가지 않습니다.',
      AUTO,
    ]);
  });

  it('asks to pick someone, or says that nobody can be picked', () => {
    expect(requestNotes([signed], NONE, true)).toEqual(['서명을 요청할 사람을 골라 주세요.']);
    expect(requestNotes([blocked], NONE, false)).toEqual(['지금 요청할 수 있는 사람이 없습니다.']);
  });

  it('counts on the button and after sending', () => {
    expect([requestLabel(0), requestLabel(2), requestedText(2)]).toEqual(['요청', '2명에게 요청', '2명에게 취합을 요청했습니다.']);
  });
});

describe('skipNotice', () => {
  it('stops a request to everyone when someone has no capture', () => {
    expect(skipNotice([signed, missed, blocked], NONE, false)).toEqual({
      lead: '캡처 없는 1명에게는 보내지 않습니다',
      names: '솔방울',
      eraseNote: null,
      question: '2명에게만 요청할까요?',
    });
    expect(skipNotice([signed, pending, blocked], withPick(NONE, ['호두'], true), true)?.eraseNote).toBe(
      '이미 서명한 1명은 앞 서명이 지워지고 다시 서명해야 합니다.',
    );
  });

  it('stays out of the way otherwise', () => {
    expect(skipNotice([signed, missed], NONE, false)).toBeNull();
    expect(skipNotice([signed, pending, blocked], NONE, true)).toBeNull();
    expect(skipNotice([blocked], NONE, false)).toBeNull();
  });
});
