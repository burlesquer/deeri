import { describe, expect, it } from 'vitest';
import { NO_OWNER_NAME } from '../../../../common/asana';
import { attendeeSummary, freshGids, meetingWhere, MY_MEETINGS_LABEL, ownerNote } from './my-meetings';

describe('my meetings', () => {
  it('calls the tab "내 회의": it also holds meetings I only attend', () => {
    expect(MY_MEETINGS_LABEL).toBe('내 회의');
  });

  it('adds no owner to a meeting I own', () => {
    expect(ownerNote({ mine: true, ownerName: '홍길동' })).toBeNull();
  });

  it('names the owner of a meeting I only attend', () => {
    expect(ownerNote({ mine: false, ownerName: '이도윤' })).toBe('담당 이도윤');
  });

  it('says so when a meeting I attend has no owner', () => {
    expect(ownerNote({ mine: false, ownerName: NO_OWNER_NAME })).toBe(NO_OWNER_NAME);
  });

  it('says when and where a meeting is, with the day first', () => {
    const meeting = { day: '2026-12-17', floor: '17', roomName: 'NAVY ROOM', startMin: 960, endMin: 1020 } as const;

    expect(meetingWhere(meeting, '2026-12-17')).toBe('오늘 · 17층 · NAVY · 16:00 – 17:00');
    expect(meetingWhere(meeting, '2026-12-15')).toBe('12월 17일 (목) · 17층 · NAVY · 16:00 – 17:00');
  });

  it('lists the first three attendees and counts the rest', () => {
    const people = (...names: string[]) => ({ attendees: names.map((name, index) => ({ gid: String(index), name })) });

    expect(attendeeSummary(people())).toBe('없음');
    expect(attendeeSummary(people('김하늘', '박서연'))).toBe('김하늘, 박서연');
    expect(attendeeSummary(people('김하늘', '박서연', '홍길동', '정해린', '한서준'))).toBe('김하늘, 박서연, 홍길동 외 2명');
  });

  it('keeps a meeting marked new until I open it, whatever a late answer says', () => {
    expect(freshGids(['2', '4'], new Set())).toEqual(new Set(['2', '4']));
    expect(freshGids(['2', '4'], new Set(['4']))).toEqual(new Set(['2']));
    expect(freshGids(null, new Set(['4']))).toEqual(new Set());
  });
});
