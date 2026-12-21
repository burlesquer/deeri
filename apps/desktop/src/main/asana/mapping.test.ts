import { describe, expect, it } from 'vitest';
import { byTime, NO_OWNER_NAME, parseEach, sectionSchema, taskSchema, toBooking, toRooms, type FloorContext } from './mapping';

const context: FloorContext = {
  floor: '16',
  projectGid: 'P16',
  rooms: [
    { gid: 'S1', name: 'NAVY ROOM' },
    { gid: 'S2', name: 'BLUE ROOM' },
  ],
};

const raw = (patch: Record<string, unknown> = {}): unknown => ({
  gid: 'T1',
  name: '[14:00-15:00] 주간 회의',
  completed: false,
  start_at: '2026-12-09T05:00:00.000Z',
  due_at: '2026-12-09T06:00:00.000Z',
  assignee: { gid: 'ME', name: '홍길동' },
  memberships: [{ project: { gid: 'P16' }, section: { gid: 'S1' } }],
  custom_fields: [
    { gid: 'F1', name: '참석자', resource_subtype: 'people', people_value: [{ gid: 'A', name: '김하늘' }] },
    { gid: 'F2', name: '회의실', resource_subtype: 'enum' },
  ],
  ...patch,
});
const booking = (patch: Record<string, unknown> = {}) => toBooking(taskSchema.parse(raw(patch)), context, 'ME');

describe('asana mapping', () => {
  it('keeps only bookable rooms, in project order', () => {
    const sections = parseEach(sectionSchema, [
      { gid: 'S1', name: 'NAVY ROOM' },
      { gid: 'S9', name: '접견실 (외부손님 미팅 only)' },
      { gid: 'S2', name: 'BLUE ROOM' },
      { gid: 'S8', name: '완료된 회의' },
      { nope: true },
    ]);

    expect(toRooms(sections)).toEqual(context.rooms);
  });

  it('turns a task into a booking in Korean time', () => {
    expect(booking()).toEqual({
      gid: 'T1',
      floor: '16',
      roomGid: 'S1',
      roomName: 'NAVY ROOM',
      title: '주간 회의',
      day: '2026-12-09',
      startMin: 840,
      endMin: 900,
      ownerName: '홍길동',
      mine: true,
      attending: false,
      attendees: [{ gid: 'A', name: '김하늘' }],
      repeat: null,
      planned: false,
      createdAt: null,
    });
  });

  it('reads the repeat and when the task was made', () => {
    const weekly = { type: 'weekly', data: { days_of_week: [3], frequency: 1 } };

    expect(booking({ recurrence: weekly, created_at: '2026-12-01T00:00:00.000Z' })).toMatchObject({
      repeat: { type: 'weekly', weekdays: [3], every: 1 },
      createdAt: '2026-12-01T00:00:00.000Z',
    });
    expect(booking({ recurrence: { type: 'never', data: null } })).toMatchObject({ repeat: null });
    // 읽을 수 없는 반복은 예약을 버리지 않고 반복 없음으로 둔다.
    expect(booking({ recurrence: { type: 'weekly', data: { date: 9 } } })).toMatchObject({ repeat: null, title: '주간 회의' });
  });

  it('trusts the real start and due times over the name', () => {
    expect(booking({ name: '[09:00-10:00] 이름과 다른 시간' })).toMatchObject({ startMin: 840, endMin: 900, title: '이름과 다른 시간' });
  });

  it('falls back to the time written in the name when only a date is set', () => {
    expect(booking({ start_at: null, due_at: null, due_on: '2026-12-10', name: '[10:00-11:30] 날짜만' })).toMatchObject({
      day: '2026-12-10',
      startMin: 600,
      endMin: 690,
    });
  });

  it('drops tasks it cannot place: no time, another day span, another project, or a non-room section', () => {
    expect(booking({ start_at: null, due_at: null, name: '시간 없음' })).toBeNull();
    expect(booking({ due_at: '2026-12-10T06:00:00.000Z' })).toBeNull();
    expect(booking({ memberships: [{ project: { gid: 'OTHER' }, section: { gid: 'S1' } }] })).toBeNull();
    expect(booking({ memberships: [{ project: { gid: 'P16' }, section: { gid: 'S9' } }] })).toBeNull();
  });

  it('marks a booking I am listed on as an attendee, whoever owns it', () => {
    const withMe = [{ gid: 'F1', name: '참석자', resource_subtype: 'people', people_value: [{ gid: 'A', name: '김하늘' }, { gid: 'ME', name: '홍길동' }] }];

    expect(booking({ assignee: { gid: 'OTHER', name: '이도윤' }, custom_fields: withMe })).toMatchObject({ mine: false, attending: true });
    expect(booking({ custom_fields: withMe })).toMatchObject({ mine: true, attending: true });
    expect(booking({ assignee: { gid: 'OTHER', name: '이도윤' } })).toMatchObject({ mine: false, attending: false });
  });

  it('does not count me as an attendee from a people field with another name', () => {
    const followers = [{ gid: 'F3', name: '협업자', resource_subtype: 'people', people_value: [{ gid: 'ME', name: '홍길동' }] }];

    expect(booking({ assignee: { gid: 'OTHER', name: '이도윤' }, custom_fields: followers })).toMatchObject({ attending: false });
  });

  it('marks other people\'s and unassigned bookings as not mine', () => {
    expect(booking({ assignee: { gid: 'OTHER', name: '이도윤' } })).toMatchObject({ mine: false, ownerName: '이도윤' });
    expect(booking({ assignee: null })).toMatchObject({ mine: false, ownerName: NO_OWNER_NAME });
  });

  it('reads attendees only from the people field named 참석자', () => {
    expect(booking({ custom_fields: [{ gid: 'F3', name: '담당 팀', resource_subtype: 'people', people_value: [{ gid: 'X', name: 'x' }] }] })?.attendees).toEqual([]);
    expect(booking({ custom_fields: null })?.attendees).toEqual([]);
  });

  it('sorts by day, then start, then room', () => {
    const a = booking();
    const b = booking({ gid: 'T2', start_at: '2026-12-09T01:00:00.000Z', due_at: '2026-12-09T02:00:00.000Z' });
    const c = booking({ gid: 'T3', start_at: '2026-12-08T05:00:00.000Z', due_at: '2026-12-08T06:00:00.000Z' });
    const sorted = [a, b, c].flatMap((entry) => (entry ? [entry] : [])).sort(byTime);

    expect(sorted.map((entry) => entry.gid)).toEqual(['T3', 'T2', 'T1']);
  });

  it('skips items of the wrong shape instead of failing the whole list', () => {
    expect(parseEach(taskSchema, [raw(), 'junk', { name: 'no gid' }])).toHaveLength(1);
  });
});
