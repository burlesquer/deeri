import { z } from 'zod';
import {
  ATTENDEES_FIELD_NAME,
  isRoomSection,
  NO_OWNER_NAME,
  type AsanaBooking,
  type AsanaFloorId,
  type AsanaPerson,
  type AsanaRoom,
} from '../../common/asana';
import { kstMoment, parseTaskName } from '../../common/asana-time';
import { toRepeat } from './recurrence';

/** 아사나 응답은 외부 자료다: 쓰는 필드만 골라 모양을 확인한다. (순수 변환) */
const refSchema = z.object({ gid: z.string(), name: z.string().nullish() });

export const meSchema = z.object({
  gid: z.string(),
  name: z.string(),
  email: z.string().nullish(),
  workspaces: z.array(refSchema).default([]),
});
export type AsanaMe = z.infer<typeof meSchema>;

export const sectionSchema = z.object({ gid: z.string(), name: z.string() });

export const fieldSettingSchema = z.object({
  custom_field: z.object({
    gid: z.string(),
    name: z.string(),
    resource_subtype: z.string().nullish(),
    enum_options: z.array(z.object({ gid: z.string(), name: z.string(), enabled: z.boolean().nullish() })).nullish(),
  }),
});

export const taskSchema = z.object({
  gid: z.string(),
  name: z.string().default(''),
  completed: z.boolean().nullish(),
  start_at: z.string().nullish(),
  due_at: z.string().nullish(),
  start_on: z.string().nullish(),
  due_on: z.string().nullish(),
  created_at: z.string().nullish(),
  /** 「반복으로 설정」. 모양은 recurrence.ts가 읽는다. */
  recurrence: z.unknown(),
  assignee: refSchema.nullish(),
  memberships: z
    .array(z.object({ project: refSchema.nullish(), section: refSchema.nullish() }))
    .nullish(),
  custom_fields: z
    .array(
      z.object({
        gid: z.string(),
        name: z.string().nullish(),
        resource_subtype: z.string().nullish(),
        people_value: z.array(refSchema).nullish(),
      }),
    )
    .nullish(),
});
export type AsanaTask = z.infer<typeof taskSchema>;

export const TASK_FIELDS = [
  'name',
  'completed',
  'start_at',
  'due_at',
  'start_on',
  'due_on',
  'created_at',
  'recurrence',
  'assignee.name',
  'memberships.project.gid',
  'memberships.section.gid',
  'custom_fields.name',
  'custom_fields.resource_subtype',
  'custom_fields.people_value.name',
].join(',');

const UNKNOWN_NAME = '이름 없음';
export { NO_OWNER_NAME };

/** 모양이 맞는 항목만 남긴다. 한두 개가 어긋나도 목록 전체를 버리지 않는다. */
export function parseEach<S extends z.ZodTypeAny>(schema: S, items: readonly unknown[]): z.infer<S>[] {
  return items.flatMap((item) => {
    const parsed = schema.safeParse(item);
    return parsed.success ? [parsed.data as z.infer<S>] : [];
  });
}

export const toPerson = (ref: z.infer<typeof refSchema>): AsanaPerson => ({ gid: ref.gid, name: ref.name ?? UNKNOWN_NAME });

export const toRooms = (sections: readonly z.infer<typeof sectionSchema>[]): AsanaRoom[] =>
  sections.filter((section) => isRoomSection(section.name)).map(({ gid, name }) => ({ gid, name }));

/** 한 층의 프로젝트에서 미리 알아 둔 것 */
export interface FloorContext {
  floor: AsanaFloorId;
  projectGid: string;
  rooms: readonly AsanaRoom[];
}

interface Slot {
  day: string;
  startMin: number;
  endMin: number;
}

/**
 * 작업의 회의 시간. 시작·마감 시각이 있으면 그대로 쓰고, 날짜만 있으면 이름 앞의 [시작-마감]을 읽는다.
 * 하루를 넘기거나 시간을 알 수 없는 작업은 타임테이블에 놓을 수 없다(null).
 */
function slotOf(task: AsanaTask, named: ReturnType<typeof parseTaskName>['range']): Slot | null {
  const start = task.start_at ? kstMoment(task.start_at) : null;
  const end = task.due_at ? kstMoment(task.due_at) : null;
  if (start && end) {
    return start.day === end.day && start.min < end.min ? { day: start.day, startMin: start.min, endMin: end.min } : null;
  }
  const day = end?.day ?? task.due_on ?? task.start_on ?? null;
  return day && named ? { day, startMin: named.startMin, endMin: named.endMin } : null;
}

/** 아사나 작업을 예약으로 바꾼다. 이 층의 룸에 있지 않거나 시간을 알 수 없으면 null */
export function toBooking(task: AsanaTask, context: FloorContext, meGid: string): AsanaBooking | null {
  const membership = task.memberships?.find((entry) => entry.project?.gid === context.projectGid);
  const room = context.rooms.find((candidate) => candidate.gid === membership?.section?.gid);
  if (!room) return null;
  const { title, range } = parseTaskName(task.name);
  const slot = slotOf(task, range);
  if (!slot) return null;
  const attendees = task.custom_fields?.find(
    (field) => field.resource_subtype === 'people' && field.name === ATTENDEES_FIELD_NAME,
  );
  const people = attendees?.people_value ?? [];
  return {
    gid: task.gid,
    floor: context.floor,
    roomGid: room.gid,
    roomName: room.name,
    title: title || task.name.trim() || UNKNOWN_NAME,
    ...slot,
    ownerName: task.assignee ? (task.assignee.name ?? UNKNOWN_NAME) : NO_OWNER_NAME,
    mine: task.assignee?.gid === meGid,
    attending: people.some((person) => person.gid === meGid),
    attendees: people.map(toPerson),
    repeat: toRepeat(task.recurrence),
    planned: false,
    createdAt: task.created_at ?? null,
  };
}

/** 날짜, 시작 시각, 룸 순서. 같은 입력에는 늘 같은 순서를 낸다. */
export const byTime = (a: AsanaBooking, b: AsanaBooking): number =>
  a.day.localeCompare(b.day) || a.startMin - b.startMin || a.roomName.localeCompare(b.roomName);
