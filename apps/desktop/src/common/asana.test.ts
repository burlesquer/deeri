import { describe, expect, it } from 'vitest';
import {
  asanaBookingInputSchema,
  asanaBookingRefSchema,
  asanaBookingUpdateSchema,
  asanaDayQuerySchema,
  asanaRepeatBookingSchema,
  asanaRepeatCheckSchema,
  asanaVerifySchema,
  floorLabel,
  isRoomSection,
  TIME_INVALID_MESSAGE,
  TITLE_REQUIRED_MESSAGE,
  TOKEN_REQUIRED_MESSAGE,
} from './asana';

const booking = {
  floor: '16',
  roomGid: '1205526623115435',
  day: '2026-12-09',
  startMin: 840,
  endMin: 900,
  title: '주간 회의',
  attendeeGids: ['1', '22'],
};

describe('asana schemas', () => {
  it('treats done-meeting and reception sections as not bookable rooms', () => {
    expect(isRoomSection('NAVY ROOM')).toBe(true);
    expect(isRoomSection('완료된 회의')).toBe(false);
    expect(isRoomSection('접견실 (외부손님 미팅 only)')).toBe(false);
  });

  it('labels floors', () => {
    expect(floorLabel('17')).toBe('17층');
  });

  it('trims the token and refuses an empty one', () => {
    expect(asanaVerifySchema.parse({ token: '  2/123/abc:def  ' })).toEqual({ token: '2/123/abc:def' });
    const empty = asanaVerifySchema.safeParse({ token: '   ' });
    expect(empty.success ? null : empty.error.issues[0]?.message).toBe(TOKEN_REQUIRED_MESSAGE);
  });

  it('accepts a weekly repeat of one to twelve weeks and refuses anything else', () => {
    const slot = { floor: '16', roomGid: '161', day: '2026-12-09', startMin: 840, endMin: 900 };

    expect(asanaRepeatCheckSchema.safeParse({ ...slot, repeat: { weekdays: [3], weeks: 12 } }).success).toBe(true);
    expect(asanaRepeatBookingSchema.safeParse({ ...booking, repeat: { weekdays: [1, 3], weeks: 1 } }).success).toBe(true);
    expect(asanaRepeatCheckSchema.safeParse({ ...slot, repeat: { weekdays: [3], weeks: 13 } }).success).toBe(false);
    expect(asanaRepeatCheckSchema.safeParse({ ...slot, repeat: { weekdays: [], weeks: 4 } }).success).toBe(false);
    expect(asanaRepeatCheckSchema.safeParse({ ...slot, repeat: { weekdays: [7], weeks: 4 } }).success).toBe(false);
    expect(asanaRepeatCheckSchema.safeParse({ ...slot, endMin: 840, repeat: { weekdays: [3], weeks: 4 } }).success).toBe(false);
    expect(asanaRepeatBookingSchema.safeParse(booking).success).toBe(false);
  });

  it('refuses a token with spaces or non-ASCII characters', () => {
    expect(asanaVerifySchema.safeParse({ token: '2/12 3' }).success).toBe(false);
    expect(asanaVerifySchema.safeParse({ token: '토큰' }).success).toBe(false);
  });

  it('accepts a booking on the ten-minute grid inside 09:00-19:00', () => {
    expect(asanaBookingInputSchema.safeParse(booking).success).toBe(true);
    expect(asanaBookingInputSchema.safeParse({ ...booking, startMin: 540, endMin: 1140 }).success).toBe(true);
  });

  it.each([
    ['off the ten-minute grid', { startMin: 845 }],
    ['before 09:00', { startMin: 530 }],
    ['after 19:00', { endMin: 1150 }],
    ['an unknown floor', { floor: '15' }],
    ['a room id that is not a number', { roomGid: '../tasks' }],
    ['a malformed day', { day: '12/09' }],
    ['an attendee id that is not a number', { attendeeGids: ['me'] }],
  ])('refuses %s', (_name, patch) => {
    expect(asanaBookingInputSchema.safeParse({ ...booking, ...patch }).success).toBe(false);
  });

  it('refuses a booking that does not end after it starts', () => {
    const parsed = asanaBookingInputSchema.safeParse({ ...booking, endMin: 840 });
    expect(parsed.success ? null : parsed.error.issues[0]?.message).toBe(TIME_INVALID_MESSAGE);
  });

  it('asks for a title', () => {
    const parsed = asanaBookingInputSchema.safeParse({ ...booking, title: '  ' });
    expect(parsed.success ? null : parsed.error.issues[0]?.message).toBe(TITLE_REQUIRED_MESSAGE);
  });

  it('needs a numeric task id to update or delete', () => {
    expect(asanaBookingUpdateSchema.safeParse({ ...booking, gid: '99' }).success).toBe(true);
    expect(asanaBookingUpdateSchema.safeParse(booking).success).toBe(false);
    expect(asanaBookingRefSchema.safeParse({ gid: '1/../2' }).success).toBe(false);
  });

  it('validates the day query', () => {
    expect(asanaDayQuerySchema.safeParse({ floor: '18', day: '2026-12-09' }).success).toBe(true);
    expect(asanaDayQuerySchema.safeParse({ floor: '18', day: 'today' }).success).toBe(false);
  });
});
