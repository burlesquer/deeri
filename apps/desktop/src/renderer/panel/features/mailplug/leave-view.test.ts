import { describe, expect, test } from 'vitest';
import { EMPTY_LINE, MAILPLUG_LIMITS, type MailplugDoc, type MailplugPerson } from '../../../../common/mailplug';
import { DAY_SEC } from '../../../../common/mailplug-leave';
import {
  dayRows,
  docCount,
  docSummary,
  filterDocs,
  filterPeople,
  leaveCount,
  leaveMark,
  lineSummary,
  monthInReach,
  roleFull,
  timeOf,
  toggleRole,
} from './leave-view';

const person = (userid: string, name = userid, department = '플랫폼팀', position = '선임'): MailplugPerson => ({ userid, name, position, department });
const doc = (id: number, state: MailplugDoc['state']): MailplugDoc => ({
  id,
  serial: `휴가-202612-${id}`,
  form: '연차',
  from: '2026-12-24',
  to: '2026-12-24',
  kind: 'full',
  spendSec: DAY_SEC,
  state,
  approvers: ['김하늘', '박서연'],
  reason: '',
});

describe('documents', () => {
  const docs = [doc(1, 'wait'), doc(2, 'approve'), doc(3, 'approve'), doc(4, 'reject')];

  test('filters and counts by state', () => {
    expect(filterDocs(docs, 'all')).toHaveLength(4);
    expect(filterDocs(docs, 'approve').map((entry) => entry.id)).toEqual([2, 3]);
    expect(docCount(docs, 'wait')).toBe(1);
  });

  test('summarises a document on one line', () => {
    expect(docSummary(doc(1, 'wait'))).toBe('연차 · 종일 · 1d · 김하늘 → 박서연');
    expect(docSummary({ ...doc(1, 'wait'), approvers: [] })).toBe('연차 · 종일 · 1d');
  });
});

describe('filterPeople', () => {
  const people = [person('sky', '김하늘', '플랫폼팀', '팀장'), person('yuna', '정유나', '경영지원팀', '매니저')];

  test('returns everyone for an empty query', () => {
    expect(filterPeople(people, '  ')).toEqual(people);
  });

  test('matches name, position and department', () => {
    expect(filterPeople(people, '하늘').map((entry) => entry.userid)).toEqual(['sky']);
    expect(filterPeople(people, '매니저').map((entry) => entry.userid)).toEqual(['yuna']);
    expect(filterPeople(people, '플랫폼').map((entry) => entry.userid)).toEqual(['sky']);
    expect(filterPeople(people, '없는말')).toEqual([]);
  });
});

describe('toggleRole', () => {
  const [a, b] = [person('a'), person('b')];

  test('adds approvers in the order picked without mutating the line', () => {
    const line = toggleRole(toggleRole(EMPTY_LINE, a, 'approvers'), b, 'approvers');
    expect(line.approvers.map((entry) => entry.userid)).toEqual(['a', 'b']);
    expect(EMPTY_LINE.approvers).toEqual([]);
  });

  test('removes on the second toggle', () => {
    const line = toggleRole(toggleRole(EMPTY_LINE, a, 'approvers'), a, 'approvers');
    expect(line.approvers).toEqual([]);
  });

  test('lets one person be both an approver and a reference', () => {
    const line = toggleRole(toggleRole(EMPTY_LINE, a, 'approvers'), a, 'references');
    expect(line.approvers.map((entry) => entry.userid)).toEqual(['a']);
    expect(line.references.map((entry) => entry.userid)).toEqual(['a']);
    expect(toggleRole(line, a, 'approvers').references.map((entry) => entry.userid)).toEqual(['a']);
  });

  test('ignores additions beyond the limit', () => {
    const full = Array.from({ length: MAILPLUG_LIMITS.approversMax }, (_, index) => person(`p${index}`)).reduce(
      (line, entry) => toggleRole(line, entry, 'approvers'),
      EMPTY_LINE,
    );
    expect(roleFull(full, 'approvers')).toBe(true);
    expect(toggleRole(full, a, 'approvers')).toBe(full);
  });
});

test('lineSummary counts both roles', () => {
  expect(lineSummary(EMPTY_LINE)).toBe('결재선 · 결재 0명(필수)');
  expect(lineSummary({ approvers: [person('a')], references: [person('b')] })).toBe('결재선 · 결재 1명(필수) · 참조 1명');
});

test('monthInReach allows a year either way', () => {
  expect(monthInReach('2027-12', '2026-12')).toBe(true);
  expect(monthInReach('2025-12', '2026-12')).toBe(true);
  expect(monthInReach('2028-01', '2026-12')).toBe(false);
});

test('timeOf keeps the clock part', () => {
  expect(timeOf('2026.12.10 10:12')).toBe('10:12');
});

test('leaveMark shows how many are off and whether I am one of them', () => {
  expect(leaveMark(null)).toBeNull();
  expect(leaveMark({ count: 2, mine: null })).toEqual({ text: '2명', label: '2명 휴가', corner: null });
  expect(leaveMark({ count: 2, mine: 'approve' })).toEqual({ text: '2명', label: '2명 휴가, 내 휴가(승인)', corner: 'filled' });
  expect(leaveMark({ count: 1, mine: 'wait' })).toEqual({ text: '1명', label: '1명 휴가, 내 휴가(결재 대기)', corner: 'dashed' });
});

test('leaveCount names the department when it is known', () => {
  expect(leaveCount('플랫폼팀', 2)).toBe('플랫폼팀 2명');
  expect(leaveCount('', 0)).toBe('0명');
});

test('dayRows gives up a row while the error notice is shown', () => {
  expect(dayRows(null)).toBe(2);
  expect(dayRows('메일플러그에서 자료를 가져오지 못했습니다.')).toBe(1);
});
