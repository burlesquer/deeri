import { randomUUID } from 'node:crypto';
import {
  TEAM_SPACE_LIMITS,
  type ScheduleEntryDto,
  type ScheduleEntryRequest,
  type ScheduleMonthDto,
} from '@deeri/shared';
import { inTransaction, type Db } from '../../db/connection.js';
import type { Clock } from '../../lib/clock.js';
import { AppError } from '../../lib/errors.js';
import type { UserRecord } from '../auth/userRepository.js';
import { toIso, viewerOf, type Viewer } from './access.js';
import type { ScheduleFields, ScheduleRecord, ScheduleRepository } from './scheduleRepository.js';

export interface ScheduleService {
  /** month: YYYY-MM. 그 달과 하루라도 겹치는 일정 */
  month(user: UserRecord, month: string): ScheduleMonthDto;
  create(user: UserRecord, input: ScheduleEntryRequest): ScheduleEntryDto;
  /** 내 일정만. 없거나 남의 것(다른 팀 포함)이면 SCHEDULE_NOT_FOUND */
  update(user: UserRecord, entryId: string, input: ScheduleEntryRequest): ScheduleEntryDto;
  remove(user: UserRecord, entryId: string): { ok: true };
  /** 일정 화면을 지금 봤다고 표시한다. */
  markSeen(user: UserRecord): { ok: true };
  /** 내가 마지막으로 본 뒤(본 적이 없으면 팀에 들어온 뒤)에 남이 만든 일정 수 */
  newEntries(viewer: Viewer): number;
}

interface Deps {
  db: Db;
  schedule: ScheduleRepository;
  clock: Clock;
}

const MONTH_FULL = `한 달에 시작하는 일정은 ${TEAM_SPACE_LIMITS.schedulesPerMonthMax}개까지 적을 수 있습니다.`;
/** YYYY-MM-DD 문자열 비교로 그 달의 모든 날(28~31일)을 덮는다. */
const LAST_DAY_BOUND = '31';

/** 하루짜리는 시작일을 끝 날로, 종일이면 시간을 비워 저장한다. */
function toFields(input: ScheduleEntryRequest): ScheduleFields {
  return {
    title: input.title,
    startDate: input.startDate,
    endDate: input.endDate ?? input.startDate,
    allDay: input.allDay,
    startTime: input.allDay ? null : input.startTime,
    endTime: input.allDay ? null : input.endTime,
  };
}

const monthOf = (date: string): string => date.slice(0, 7);

export function createScheduleService(deps: Deps): ScheduleService {
  const { db, schedule, clock } = deps;

  const toDto = (viewer: Viewer, record: ScheduleRecord): ScheduleEntryDto => ({
    id: record.id,
    userId: record.userId,
    nickname: record.nickname,
    name: record.name,
    character: record.character,
    title: record.title,
    startDate: record.startDate,
    endDate: record.endDate,
    allDay: record.allDay,
    startTime: record.startTime,
    endTime: record.endTime,
    createdAt: toIso(record.createdAt),
    mine: record.userId === viewer.userId,
  });

  const seenBaseline = (viewer: Viewer): number => schedule.seenAt(viewer.userId, viewer.teamId) ?? viewer.joinedAt;

  /** 시작하는 달마다 한 사람의 일정 수를 제한한다. exceptId: 고치는 중인 그 일정 */
  const ensureRoom = (viewer: Viewer, fields: ScheduleFields, exceptId?: string): void => {
    const used = schedule.countStartingIn(viewer.teamId, viewer.userId, monthOf(fields.startDate), exceptId);
    if (used >= TEAM_SPACE_LIMITS.schedulesPerMonthMax) throw new AppError('VALIDATION', MONTH_FULL);
  };

  /** 다른 팀의 일정과 남의 일정은 없는 것과 똑같이 보인다. */
  const ownEntry = (viewer: Viewer, entryId: string): ScheduleRecord => {
    const entry = schedule.findById(entryId);
    if (!entry || entry.teamId !== viewer.teamId || entry.userId !== viewer.userId) {
      throw new AppError('SCHEDULE_NOT_FOUND');
    }
    return entry;
  };

  const reload = (viewer: Viewer, entryId: string): ScheduleEntryDto => {
    const entry = schedule.findById(entryId);
    if (!entry) throw new AppError('SCHEDULE_NOT_FOUND');
    return toDto(viewer, entry);
  };

  return {
    month(user, month) {
      const viewer = viewerOf(user);
      const entries = schedule.listOverlapping(viewer.teamId, `${month}-01`, `${month}-${LAST_DAY_BOUND}`);
      return {
        month,
        entries: entries.map((entry) => toDto(viewer, entry)),
        seenAt: toIso(seenBaseline(viewer)),
      };
    },

    create(user, input) {
      const viewer = viewerOf(user);
      const fields = toFields(input);
      const id = randomUUID();
      inTransaction(db, () => {
        ensureRoom(viewer, fields);
        schedule.insert({ id, teamId: viewer.teamId, userId: viewer.userId, createdAt: clock(), ...fields });
      });
      return reload(viewer, id);
    },

    update(user, entryId, input) {
      const viewer = viewerOf(user);
      const fields = toFields(input);
      inTransaction(db, () => {
        const entry = ownEntry(viewer, entryId);
        ensureRoom(viewer, fields, entry.id);
        schedule.update(entry.id, fields);
      });
      return reload(viewer, entryId);
    },

    remove(user, entryId) {
      const viewer = viewerOf(user);
      schedule.delete(ownEntry(viewer, entryId).id);
      return { ok: true };
    },

    markSeen(user) {
      const viewer = viewerOf(user);
      schedule.markSeen(viewer.userId, viewer.teamId, clock());
      return { ok: true };
    },

    newEntries: (viewer) => schedule.countNewByOthers(viewer.teamId, viewer.userId, seenBaseline(viewer)),
  };
}
