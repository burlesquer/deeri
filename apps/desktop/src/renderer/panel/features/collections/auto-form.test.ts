import { DEFAULT_AUTO_COLLECTION, type AutoCollectionDto } from '@deeri/shared';
import { describe, expect, test } from 'vitest';
import { fitsBubble } from '../../../../common/pet-bubble';
import { WHY } from '../../why';
import {
  autoCardNote,
  autoPeople,
  captureStateOf,
  DEADLINE_DAY_OPTIONS,
  formOf,
  MONTH_DAY_OPTIONS,
  nextLine,
  picksOf,
  toSettings,
  turnedOff,
  WEEKDAY_OPTIONS,
} from './auto-form';
import { withPick } from './request-people';

const PEOPLE = [
  { userId: 'a', nickname: '도토리', name: '오서명' },
  { userId: 'b', nickname: '밤톨', name: null },
  { userId: 'c', nickname: '호두', name: '박호두' },
];
const dto = (overrides: Partial<AutoCollectionDto> = {}): AutoCollectionDto => ({
  ...DEFAULT_AUTO_COLLECTION,
  nextAt: null,
  people: PEOPLE,
  ...overrides,
});
const people = autoPeople(PEOPLE);

describe('고르는 값', () => {
  test('요일은 월요일부터, 날은 28일까지, 기한은 보낸 날부터 3일 뒤까지', () => {
    expect(WEEKDAY_OPTIONS.map(({ label }) => label)).toEqual(['월요일', '화요일', '수요일', '목요일', '금요일', '토요일', '일요일']);
    expect(WEEKDAY_OPTIONS[0]?.value).toBe('1');
    expect(WEEKDAY_OPTIONS.at(-1)?.value).toBe('0');
    expect(MONTH_DAY_OPTIONS).toHaveLength(28);
    expect(MONTH_DAY_OPTIONS.at(-1)).toEqual({ value: '28', label: '28일' });
    expect(DEADLINE_DAY_OPTIONS.map(({ label }) => label)).toEqual(['보낸 날', '1일 뒤', '2일 뒤', '3일 뒤']);
  });
});

describe('사람', () => {
  test('모두에게 보내는 설정이면 모두 골라져 있다', () => {
    const picks = picksOf(dto());
    expect(toSettings(formOf(dto()), people, picks)).toMatchObject({ ok: true, data: { enabled: true, userIds: null } });
  });

  test('일부만 고르면 그 사람들만 보낸다. 그 뒤에 들어온 사람은 고르지 않은 것으로 본다', () => {
    const picks = picksOf(dto({ userIds: ['a'] }));
    expect(toSettings(formOf(dto()), people, picks)).toMatchObject({ ok: true, data: { userIds: ['a'] } });
    const all = withPick(picks, ['b', 'c'], true);
    expect(toSettings(formOf(dto()), people, all)).toMatchObject({ ok: true, data: { userIds: null } });
  });

  test('아무도 고르지 않으면 저장하지 않는다', () => {
    const none = withPick(new Map(), ['a', 'b', 'c'], false);
    expect(toSettings(formOf(dto()), people, none)).toEqual({ ok: false, message: '서명을 요청할 사람을 골라 주세요.' });
  });

  test('복후비만 지금 캡처가 있는지 적는다. 캡처가 없어도 고를 수 있다', () => {
    const withCapture = [
      { ...PEOPLE[0]!, noCapture: false },
      { ...PEOPLE[1]!, noCapture: true },
    ];
    const stateOf = captureStateOf(withCapture);
    const rows = autoPeople(withCapture);
    expect(rows.map(stateOf)).toEqual(['캡처 있음', '지금 캡처 없음']);
    expect(rows.every((row) => row.noCapture === undefined)).toBe(true);
    expect(people.map(captureStateOf(PEOPLE))).toEqual([null, null, null]);
  });
});

describe('보내는 때', () => {
  test('지정은 날짜를 골라야 하고, 보낸 날이 기한이면 기한 시간이 더 뒤여야 한다', () => {
    const form = formOf(dto());
    const picks = picksOf(dto());
    expect(toSettings({ ...form, cycle: 'once' }, people, picks)).toEqual({ ok: false, message: '보내는 날을 골라 주세요.' });
    expect(toSettings({ ...form, cycle: 'once', date: '2027-01-04' }, people, picks)).toMatchObject({ ok: true, data: { date: '2027-01-04' } });
    expect(toSettings({ ...form, deadlineTime: '10:00' }, people, picks)).toEqual({
      ok: false,
      message: '서명 기한은 보내는 때보다 뒤여야 합니다.',
    });
    expect(toSettings({ ...form, deadlineDays: 1, deadlineTime: '09:00' }, people, picks).ok).toBe(true);
  });

  test('끌 때는 다른 값을 그대로 두고 끄기만 한다', () => {
    const on = dto({ enabled: true, userIds: ['a'], nextAt: '2026-12-25T01:00:00.000Z' });
    expect(turnedOff(on)).toEqual({ ...DEFAULT_AUTO_COLLECTION, enabled: false, userIds: ['a'] });
  });
});

describe('취합 화면', () => {
  test('켜져 있을 때만 다음 요청을 적는다', () => {
    const on = { enabled: true, nextAt: '2026-12-25T01:00:00.000Z' };
    expect(nextLine(on)).toBe('다음 요청 12월 25일(금) 10:00');
    expect(autoCardNote(on)).toBe('자동 요청 켜짐 · 다음 요청 12월 25일(금) 10:00');
    expect(autoCardNote({ enabled: false, nextAt: null })).toBeNull();
    expect(autoCardNote(null)).toBeNull();
  });

  test('꺼진 「취합 요청」의 말풍선은 풍선에 들어간다', () => {
    expect(fitsBubble(WHY.autoOn)).toBe(true);
  });
});
