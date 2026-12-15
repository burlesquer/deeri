import { z } from 'zod';

/**
 * 아사나 회의실 예약. 토큰은 이 PC의 메인 프로세스에만 있고, 서버로도 렌더러로도 가지 않는다.
 * 회의실은 층마다 프로젝트 하나, 룸마다 섹션 하나이고, 예약은 그 섹션의 작업이다.
 */
export const ASANA_TOKEN_PAGE_URL = 'https://app.asana.com/0/my-apps';

/** 회의실 프로젝트가 있는 워크스페이스 */
export const ASANA_WORKSPACE_GID = '1203917235288884';

export const ASANA_FLOORS = [
  { id: '16', label: '16층', projectGid: '1205526583481869' },
  { id: '17', label: '17층', projectGid: '1205526583481854' },
  { id: '18', label: '18층', projectGid: '1204212258445761' },
] as const;
export type AsanaFloorId = (typeof ASANA_FLOORS)[number]['id'];
export const ASANA_FLOOR_IDS = ASANA_FLOORS.map((floor) => floor.id) as [AsanaFloorId, ...AsanaFloorId[]];

export const floorLabel = (id: AsanaFloorId): string => ASANA_FLOORS.find((floor) => floor.id === id)?.label ?? id;
/** 룸 이름 끝의 ROOM은 떼고 보여 준다: 'NAVY ROOM' → 'NAVY' */
export const shortRoomName = (name: string): string => name.replace(/\s*ROOM\s*$/i, '').trim() || name;

/** 룸이 아닌 섹션: 끝난 회의를 모아 두는 곳과 예약을 받지 않는 접견실 */
const NON_ROOM_PREFIXES = ['완료된', '접견실'] as const;
export const isRoomSection = (name: string): boolean =>
  !NON_ROOM_PREFIXES.some((prefix) => name.trim().startsWith(prefix));

/** 담당자가 없는 작업의 담당자 자리에 적는 말 */
export const NO_OWNER_NAME = '담당자 없음';

/** 참석자를 적는 사용자 지정 필드의 이름 */
export const ATTENDEES_FIELD_NAME = '참석자';

/** 예약할 수 있는 시간: 09:00 ~ 19:00 (자정부터 센 분, 한국 시간) */
export const DAY_START_MIN = 9 * 60;
export const DAY_END_MIN = 19 * 60;
/** 예약 시간의 가장 작은 단위 */
export const BOOKING_STEP_MIN = 10;

export const ASANA_LIMITS = { tokenMax: 200, titleMax: 80, attendeesMax: 30 } as const;
/** 반복 예약은 길어야 12주 */
export const REPEAT_WEEKS_MAX = 12;

/** 펫 메뉴의 잠금과 느낌표에 쓰는 상태. invalid는 저장한 토큰을 아사나가 더는 받아 주지 않는다는 뜻이다. */
export type AsanaStatus = 'none' | 'verified' | 'invalid';

export interface AsanaOverview {
  status: AsanaStatus;
}

/** 새로 참석하게 된 회의: 남이 담당자이고 내가 참석자인, 아직 눌러 보지 않은 회의의 작업 gid. 본 기록은 Deeri 서버가 계정별로 갖는다. */
export interface AsanaNews {
  unseen: readonly string[];
}

export interface AsanaVerifiedAccount {
  name: string;
  email: string | null;
  workspaceName: string;
  /** 끝 네 자리만 남긴 토큰 */
  tokenMasked: string;
  /** ISO 시각 */
  verifiedAt: string;
}

export interface AsanaAccountView {
  status: AsanaStatus;
  verified: AsanaVerifiedAccount | null;
}

export interface AsanaPerson {
  gid: string;
  name: string;
}

export interface AsanaRoom {
  /** 섹션 gid */
  gid: string;
  name: string;
}

export interface AsanaBooking {
  /** 작업 gid */
  gid: string;
  floor: AsanaFloorId;
  roomGid: string;
  roomName: string;
  /** 앞의 [시작-마감]을 뗀 회의 제목 */
  title: string;
  /** 한국 시간 날짜 'YYYY-MM-DD' */
  day: string;
  /** 자정부터 센 분(한국 시간) */
  startMin: number;
  endMin: number;
  ownerName: string;
  /** 내가 담당자인 예약. 수정과 삭제는 이런 예약만 할 수 있다. */
  mine: boolean;
  /** 참석자 필드에 내가 들어 있는 회의. 담당자가 나여도 참석자에 있으면 참이다. */
  attending: boolean;
  attendees: readonly AsanaPerson[];
}

export interface AsanaDayView {
  floor: AsanaFloorId;
  day: string;
  rooms: readonly AsanaRoom[];
  bookings: readonly AsanaBooking[];
}

/** 반복 예약의 하루: 예약할 수 있는지, 못 하면 왜인지 */
export interface AsanaRepeatDay {
  day: string;
  /** free 예약할 수 있음, busy 다른 회의와 겹침, past 이미 지남 */
  state: 'free' | 'busy' | 'past';
  /** 겹치는 회의 */
  clash: { title: string; ownerName: string } | null;
}

export interface AsanaRepeatResult {
  created: readonly AsanaBooking[];
  /** 겹치거나 지나서 건너뛴 날 */
  skipped: readonly string[];
  /** 아사나가 받아 주지 않아 만들지 못한 날 */
  failed: readonly string[];
}

const GID_PATTERN = /^\d{1,32}$/;
const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const gidSchema = z.string().regex(GID_PATTERN);
const daySchema = z.string().regex(DAY_PATTERN);
const floorSchema = z.enum(ASANA_FLOOR_IDS);
const minuteSchema = z.number().int().multipleOf(BOOKING_STEP_MIN).min(DAY_START_MIN).max(DAY_END_MIN);

export const TOKEN_REQUIRED_MESSAGE = '아사나 토큰을 입력해 주세요.';
export const TOKEN_INVALID_FORMAT_MESSAGE = '아사나 토큰을 다시 확인해 주세요.';
export const TITLE_REQUIRED_MESSAGE = '회의 제목을 입력해 주세요.';
export const TITLE_TOO_LONG_MESSAGE = `회의 제목은 ${ASANA_LIMITS.titleMax}자까지 쓸 수 있습니다.`;
export const TIME_INVALID_MESSAGE = '시작과 마감 시간을 다시 골라 주세요.';
export const ATTENDEES_TOO_MANY_MESSAGE = `참석자는 ${ASANA_LIMITS.attendeesMax}명까지 고를 수 있습니다.`;

/** 토큰은 공백 없는 ASCII 글자뿐이다(HTTP 머리말에 그대로 실린다). */
const TOKEN_PATTERN = /^[\x21-\x7e]+$/;
export const asanaVerifySchema = z.object({
  token: z
    .string()
    .trim()
    .min(1, TOKEN_REQUIRED_MESSAGE)
    .max(ASANA_LIMITS.tokenMax, TOKEN_INVALID_FORMAT_MESSAGE)
    .regex(TOKEN_PATTERN, TOKEN_INVALID_FORMAT_MESSAGE),
});
export type AsanaVerifyInput = z.infer<typeof asanaVerifySchema>;

export const asanaDayQuerySchema = z.object({ floor: floorSchema, day: daySchema });
export type AsanaDayQuery = z.infer<typeof asanaDayQuerySchema>;

const bookingFields = z.object({
  floor: floorSchema,
  roomGid: gidSchema,
  day: daySchema,
  startMin: minuteSchema,
  endMin: minuteSchema,
  title: z.string().trim().min(1, TITLE_REQUIRED_MESSAGE).max(ASANA_LIMITS.titleMax, TITLE_TOO_LONG_MESSAGE),
  attendeeGids: z.array(gidSchema).max(ASANA_LIMITS.attendeesMax, ATTENDEES_TOO_MANY_MESSAGE),
});
const endsAfterStart = (value: { startMin: number; endMin: number }): boolean => value.endMin > value.startMin;

export const asanaBookingInputSchema = bookingFields.refine(endsAfterStart, { message: TIME_INVALID_MESSAGE });
export type AsanaBookingInput = z.infer<typeof asanaBookingInputSchema>;

export const asanaBookingUpdateSchema = bookingFields
  .extend({ gid: gidSchema })
  .refine(endsAfterStart, { message: TIME_INVALID_MESSAGE });
export type AsanaBookingUpdateInput = z.infer<typeof asanaBookingUpdateSchema>;

const WEEKDAY_MAX = 6;
export const asanaRepeatSchema = z.object({
  /** 요일들(일요일 0) */
  weekdays: z.array(z.number().int().min(0).max(WEEKDAY_MAX)).min(1).max(WEEKDAY_MAX + 1),
  weeks: z.number().int().min(1).max(REPEAT_WEEKS_MAX),
});
export type AsanaRepeat = z.infer<typeof asanaRepeatSchema>;

/** 반복할 날들이 비어 있는지 묻는다. */
export const asanaRepeatCheckSchema = bookingFields
  .pick({ floor: true, roomGid: true, day: true, startMin: true, endMin: true })
  .extend({ repeat: asanaRepeatSchema })
  .refine(endsAfterStart, { message: TIME_INVALID_MESSAGE });
export type AsanaRepeatCheckInput = z.infer<typeof asanaRepeatCheckSchema>;

export const asanaRepeatBookingSchema = bookingFields
  .extend({ repeat: asanaRepeatSchema })
  .refine(endsAfterStart, { message: TIME_INVALID_MESSAGE });
export type AsanaRepeatBookingInput = z.infer<typeof asanaRepeatBookingSchema>;

export const asanaBookingRefSchema = z.object({ gid: gidSchema });
export type AsanaBookingRef = z.infer<typeof asanaBookingRefSchema>;
