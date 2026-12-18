import { WHY } from '../../why';
import type { CollectionDto, WeeklyReportMemberDto, WeeklyReportTeamDto, WeeklyReportWeekDto } from '@deeri/shared';
import { describe, expect, it } from 'vitest';
import { blockingWeek, collectCard, compileCard, ledgerResultText, memberMeta, memberStateText, memberStatusMeta, requestPeople } from './collect-cards';
import { awaitedElsewhere, editWhy, isPastLocally, writeCard } from './write-card';

const NOW = Date.parse('2026-12-17T07:00:00Z');
const AFTER = Date.parse('2026-12-18T09:00:00Z');
const COLLECTION: CollectionDto = {
  id: 'c1',
  scope: '2026-12-14',
  requestedAt: '2026-12-17T01:00:00.000Z',
  deadline: '2026-12-18T08:30:00.000Z',
  state: 'active',
  open: true,
  total: 5,
  signed: 3,
};
const ENDED: CollectionDto = { ...COLLECTION, state: 'ended', open: false };
const WEEK: WeeklyReportWeekDto = {
  weekStart: '2026-12-14',
  weekEnd: '2026-12-18',
  isCurrent: true,
  collection: COLLECTION,
  defaultDeadline: '2026-12-18T08:30:00.000Z',
};
const BEFORE: WeeklyReportWeekDto = { ...WEEK, collection: null };
const PAST: WeeklyReportWeekDto = { ...WEEK, isCurrent: false, collection: ENDED };
const MINE = { week: WEEK, managerNickname: '도토리', status: 'pending', signedAt: null, editable: true, askedAgain: false } as const;
const LOCKED_NOTE = '마감되어 업무를 고칠 수 없습니다. 고치려면 보고 관리자(도토리)가 취합을 새로 요청해야 합니다.';
const SIGNED = { ...MINE, status: 'signed', signedAt: '2026-12-17T06:40:00.000Z', entryCount: 2 } as const;

describe('writeCard', () => {
  it('lets people write freely until the manager asks for signatures', () => {
    expect(writeCard({ ...MINE, week: BEFORE, status: null, entryCount: 2 }, NOW)).toEqual({
      status: null,
      lead: '취합 요청 전',
      notes: ['자유롭게 쓰고 고칠 수 있습니다.', '보고 관리자(도토리)가 취합을 요청하면 서명할 수 있습니다.'],
      button: '제출하기',
      buttonWhy: WHY.weeklyNotAsked,
    });
  });

  it('asks for the signature with the time left', () => {
    expect(writeCard({ ...MINE, entryCount: 2 }, NOW)).toEqual({
      status: 'pending',
      lead: '서명 필요 · 25시간 남음',
      notes: ['보고 관리자(도토리)가 취합을 요청했습니다.', '기한 2026-12-18 17:30 · 지나면 자동 서명됩니다.'],
      button: '제출하기',
      buttonWhy: null,
    });
  });

  it('keeps the sign button but locks it until something is written', () => {
    const empty = writeCard({ ...MINE, entryCount: 0 }, NOW);
    expect(empty).toMatchObject({ button: '제출하기', buttonWhy: WHY.weeklyNoEntry });
    // 까닭은 말풍선이 말한다: 화면에 한 번 더 적지 않는다.
    expect(empty.notes).toEqual(['보고 관리자(도토리)가 취합을 요청했습니다.', '기한 2026-12-18 17:30 · 지나면 자동 서명됩니다.']);
  });

  it('explains that editing undoes the signature', () => {
    expect(writeCard(SIGNED, NOW)).toEqual({
      status: 'signed',
      lead: '서명 완료 12월 17일',
      notes: ['업무를 고치면 서명이 풀리고, 다시 서명하면 됩니다.', '기한 2026-12-18 17:30'],
      button: '크게 보기',
      buttonWhy: null,
    });
  });

  it('tells a person who was asked again to sign again', () => {
    expect(writeCard({ ...MINE, askedAgain: true, entryCount: 2 }, NOW)).toEqual({
      status: 'pending',
      lead: '다시 서명해 주세요 · 25시간 남음',
      notes: ['앞 서명은 지워졌습니다. 내용을 확인하고 다시 서명해 주세요.', '기한 2026-12-18 17:30 · 지나면 자동 서명됩니다.'],
      button: '제출하기',
      buttonWhy: null,
    });
  });

  it('says only the manager can open a closed week again', () => {
    const closed = { ...SIGNED, editable: false, week: { ...WEEK, collection: ENDED } };
    expect(writeCard(closed, AFTER).notes).toEqual([LOCKED_NOTE]);
  });

  it('says the unsigned work still goes into the workbook but is locked', () => {
    const late = { ...MINE, status: 'deemed', editable: false, week: { ...WEEK, collection: ENDED } } as const;
    expect(writeCard({ ...late, entryCount: 1 }, AFTER)).toEqual({
      status: 'deemed',
      lead: '자동 서명',
      notes: ['직접 서명하지 않았지만 적어 둔 업무가 그대로 엑셀에 들어갑니다.', LOCKED_NOTE],
      button: '제출하기',
      buttonWhy: WHY.weeklyDeemed,
    });
    expect(writeCard({ ...late, entryCount: 0 }, AFTER).notes[0]).toBe('적어 둔 업무가 없습니다.');
  });

  it('asks for the signature of a past week the manager opened again', () => {
    const reopened = { ...MINE, entryCount: 1, week: { ...PAST, collection: COLLECTION } };
    expect(writeCard(reopened, NOW)).toMatchObject({ status: 'pending', button: '제출하기', buttonWhy: null });
  });

  it('only shows a past week that was never collected', () => {
    const past = { editable: false, week: PAST } as const;
    expect(writeCard({ ...MINE, ...past, week: { ...PAST, collection: null }, status: null, entryCount: 1 }, AFTER)).toMatchObject({
      lead: '서명 없음',
      notes: ['취합을 요청하지 않은 주입니다.', '지난 업무는 보기만 할 수 있습니다.'],
      button: '제출하기',
      buttonWhy: WHY.weeklyNeverAsked,
    });
  });

  it('tells someone who was not asked that nothing is asked of them', () => {
    expect(writeCard({ ...MINE, status: null, entryCount: 1 }, NOW)).toMatchObject({
      lead: '이번 취합에서는 서명하지 않습니다',
      notes: ['이번 취합의 대상이 아닙니다. 업무는 기한까지 자유롭게 쓰고 고칠 수 있습니다.'],
      button: '제출하기',
      buttonWhy: WHY.weeklyNotTarget,
    });
    const locked = { ...MINE, status: null, editable: false, entryCount: 1 };
    expect(writeCard({ ...locked, week: { ...WEEK, collection: ENDED } }, AFTER).notes).toEqual([LOCKED_NOTE]);
    expect(writeCard({ ...locked, week: PAST }, AFTER).notes).toEqual(['지난 업무는 보기만 할 수 있습니다.']);
  });
});

describe('editWhy', () => {
  it('says nothing while the week can be edited', () => {
    expect(editWhy(MINE)).toBeNull();
    expect(editWhy({ ...MINE, week: BEFORE, status: null })).toBeNull();
  });

  it('says a closed week is locked', () => {
    const closed = { ...MINE, editable: false, week: { ...WEEK, collection: ENDED } };
    expect(editWhy({ ...closed, status: 'signed' })).toBe(WHY.weeklyLocked);
    expect(editWhy({ ...closed, status: 'deemed' })).toBe(WHY.weeklyLocked);
    expect(editWhy({ ...closed, status: null })).toBe(WHY.weeklyLocked);
    expect(editWhy({ ...closed, status: 'deemed', week: PAST })).toBe(WHY.weeklyLocked);
  });

  it('says a past week nobody asked about is only for reading', () => {
    const past = { ...MINE, editable: false, status: null };
    expect(editWhy({ ...past, week: { ...PAST, collection: null } })).toBe(WHY.weeklyPast);
    expect(editWhy({ ...past, week: PAST })).toBe(WHY.weeklyPast);
  });
});

describe('isPastLocally', () => {
  it('asks the server again once the deadline passes on a week that still looks editable', () => {
    expect(isPastLocally({ week: WEEK, editable: true }, NOW)).toBe(false);
    expect(isPastLocally({ week: WEEK, editable: true }, AFTER)).toBe(true);
    expect(isPastLocally({ week: WEEK, editable: false }, AFTER)).toBe(false);
    expect(isPastLocally({ week: BEFORE, editable: true }, AFTER)).toBe(false);
  });
});

describe('awaitedElsewhere', () => {
  it('is the week to open instead, when my signature is awaited in another week', () => {
    expect(awaitedElsewhere({ week: WEEK, awaitedWeek: null })).toBeNull();
    expect(awaitedElsewhere({ week: WEEK, awaitedWeek: '2026-12-14' })).toBeNull();
    expect(awaitedElsewhere({ week: WEEK, awaitedWeek: '2026-12-07' })).toBe('2026-12-07');
  });
});

const member = (
  nickname: string,
  status: WeeklyReportMemberDto['status'],
  entryCount = 1,
  left = false,
): WeeklyReportMemberDto => ({
  userId: nickname,
  nickname,
  name: null,
  character: { body: 0, hat: 0, face: 0, neck: 0 } as WeeklyReportMemberDto['character'],
  status,
  signedAt: status === 'signed' ? '2026-12-17T06:40:00.000Z' : null,
  askedAgain: false,
  entryCount,
  left,
});
const COMPILE = { projects: { total: 5, done: 2 }, kinds: { total: 4, done: 1 }, undecided: 0 };
const TEAM: WeeklyReportTeamDto = {
  week: { ...WEEK, collection: { ...COLLECTION, total: 3, signed: 1 } },
  members: [member('도토리', 'signed'), member('은행', 'pending'), member('잣송이', 'pending', 0)],
  compile: COMPILE,
  detailReady: false,
  finalReady: false,
  activeWeek: null,
};
const IDLE: WeeklyReportTeamDto = {
  ...TEAM,
  week: BEFORE,
  members: [member('도토리', null), member('은행', null), member('잣송이', null, 0)],
  detailReady: false,
};
const CLOSED: WeeklyReportTeamDto = {
  ...TEAM,
  week: { ...WEEK, collection: { ...ENDED, total: 2, signed: 1 } },
  members: [member('도토리', 'signed'), member('은행', 'deemed')],
  detailReady: true,
};

describe('collectCard', () => {
  it('counts who has written before the request', () => {
    expect(collectCard(IDLE, NOW)).toEqual({
      mark: null,
      lead: '취합 요청 전 · 3명 중 2명 작성',
      notes: ['서명 기한 12월 18일(금) 17:30'],
    });
  });

  it('does not promise a deadline that has passed', () => {
    expect(collectCard(IDLE, AFTER).notes[0]).toBe('이번 주 서명 기한(12월 18일(금) 17:30)이 지나, 요청할 때 새로 정합니다.');
  });

  it('names who has not signed while collecting', () => {
    expect(collectCard(TEAM, NOW)).toEqual({
      mark: 'alert',
      lead: '3명 중 1명 서명 · 25시간 남음',
      notes: ['아직 서명하지 않은 사람: 은행, 잣송이', '12월 17일 10:00 요청 · 기한 12월 18일(금) 17:30'],
    });
  });

  it('is ready for a new one after the deadline', () => {
    expect(collectCard(CLOSED, AFTER)).toMatchObject({
      lead: '최근 취합 · 12월 18일 마감',
      notes: ['2명 중 1명 서명 · 자동 서명 1명', '「취합 요청」을 누르면 새로 취합합니다.'],
    });
  });

  it('says what undoes a signature once everyone signed, while it can still be undone', () => {
    const collection = { ...ENDED, open: true, total: 1, signed: 1 };
    const all = { ...CLOSED, members: [member('도토리', 'signed')], week: { ...WEEK, collection } };
    expect(collectCard(all, NOW)).toMatchObject({ mark: 'ok', lead: '1명 모두 서명' });
    expect(collectCard(all, NOW).notes[0]).toBe('기한 전에 업무를 고친 사람은 서명이 풀리고, 다시 서명해야 합니다.');
    const past = { ...all, week: { ...all.week, isCurrent: false, collection: { ...collection, open: false } } };
    expect(collectCard(past, AFTER).notes).toEqual(['1명 모두 서명', '「취합 요청」을 누르면 새로 취합합니다.']);
  });

  it('says which other week has to end first, whatever this week looks like', () => {
    const idle = { ...IDLE, activeWeek: '2026-12-07' };
    expect(blockingWeek(idle)).toBe('2026-12-07');
    expect(collectCard(idle, NOW)).toEqual({ mark: null, lead: '12월 7일 ~ 11일 취합이 진행 중입니다', notes: [] });
    const closed = { ...CLOSED, activeWeek: '2026-11-30' };
    expect(collectCard(closed, AFTER)).toEqual({
      mark: null,
      lead: '11월 30일 ~ 12월 4일 취합이 진행 중입니다',
      notes: ['최근 취합: 2명 중 1명 서명 · 자동 서명 1명'],
    });
  });

  it('is not blocked by its own collection, nor while that one can still be added to', () => {
    expect(blockingWeek(IDLE)).toBeNull();
    expect(blockingWeek({ ...TEAM, activeWeek: '2026-12-14' })).toBeNull();
    const all = { ...ENDED, open: true, total: 1, signed: 1 };
    expect(blockingWeek({ ...CLOSED, week: { ...WEEK, collection: all }, activeWeek: '2026-12-07' })).toBeNull();
  });

  it('says a past week was never collected', () => {
    const past = { ...IDLE, week: { ...BEFORE, isCurrent: false } };
    expect(collectCard(past, AFTER)).toEqual({
      mark: null,
      lead: '3명 중 2명 작성',
      notes: ['취합을 요청하지 않은 주입니다.', '요청하면 기한까지 이 주의 업무를 고치고 서명할 수 있습니다.'],
    });
  });
});

describe('compileCard', () => {
  it('shows the progress and what is still needed', () => {
    // 꺼진 버튼의 까닭은 화면에 적지 않고, 누르면 캐릭터가 말한다.
    expect(compileCard(TEAM)).toEqual({
      notes: ['프로젝트별 5개 중 2개, 통합 4개 중 1개 정리함'],
      openable: false,
      openWhy: WHY.compileNotReady,
      // 「정리하기」와 같은 말을 하지 않는다: 이 버튼은 정리하는 버튼이 아니라 받는 버튼이다.
      finalWhy: WHY.finalNotCollected,
    });
    expect(compileCard(CLOSED)).toMatchObject({ openable: true, finalWhy: WHY.finalNotReady });
    expect(compileCard(IDLE)).toMatchObject({ openable: false, openWhy: WHY.compileNotReady });
  });

  it('points at undecided projects, an empty week and a finished one', () => {
    expect(compileCard({ ...CLOSED, compile: { ...COMPILE, undecided: 2 } }).notes[1]).toBe(
      '업무 구분을 정하지 않은 프로젝트가 2개 있습니다.',
    );
    const empty = { projects: { total: 0, done: 0 }, kinds: { total: 0, done: 0 }, undecided: 0 };
    const idle = [member('도토리', 'pending', 0)];
    expect(compileCard({ ...TEAM, members: idle, compile: empty })).toEqual({
      notes: [],
      openable: false,
      openWhy: WHY.compileEmpty,
      finalWhy: WHY.compileEmpty,
    });
    const done = { projects: { total: 5, done: 5 }, kinds: { total: 4, done: 4 }, undecided: 0 };
    expect(compileCard({ ...TEAM, compile: done }).notes).toEqual(['프로젝트별 5개, 통합 4개 모두 정리함']);
    expect(compileCard({ ...CLOSED, compile: done, finalReady: true }).notes).toEqual(['프로젝트별 5개, 통합 4개 모두 정리함']);
  });
});

describe('collect wording', () => {
  it('writes the member line', () => {
    expect(memberMeta(member('도토리', 'signed', 3))).toBe('업무 3건 · 서명 완료 12월 17일 15:40');
    expect(memberMeta(member('은행', 'pending'))).toBe('업무 1건 · 서명 전');
    expect(memberMeta({ ...member('은행', 'pending'), askedAgain: true })).toBe('업무 1건 · 서명 전 · 다시 요청함');
    expect(memberMeta(member('은행', 'deemed', 2, true))).toBe('업무 2건 · 자동 서명 · 팀을 나감');
    expect(memberMeta(member('은행', null))).toBe('업무 1건');
    expect(memberMeta(member('은행', 'deemed', 2), true)).toBe('업무 2건 · 자동 서명');
    expect(memberMeta(member('도토리', 'signed', 3), true)).toBe('업무 3건 · 12월 17일 서명');
  });

  it('leaves the count out next to the list of entries, unless there is nothing else to say', () => {
    expect(memberStatusMeta(member('도토리', 'signed', 3))).toBe('서명 완료 12월 17일 15:40');
    expect(memberStatusMeta(member('은행', 'deemed', 2, true))).toBe('자동 서명 · 팀을 나감');
    expect(memberStatusMeta(member('은행', null))).toBe('업무 1건');
    expect(memberStateText(member('은행', null))).toBeNull();
  });

  it('asks only the people still in the team', () => {
    expect(requestPeople([member('도토리', null), member('은행', null, 1, true)]).map(({ userId }) => userId)).toEqual(['도토리']);
  });

  it('tells where the workbook went', () => {
    expect(ledgerResultText({ saved: true, fileName: '주간보고_20261218.xlsx' })).toBe('주간보고_20261218.xlsx: 저장했습니다.');
    expect(ledgerResultText({ saved: false, fileName: null })).toBe('저장을 취소했습니다.');
  });
});
