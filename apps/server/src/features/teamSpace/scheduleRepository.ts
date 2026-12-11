import { characterSchema, type Character } from '@deeri/shared';
import type { Db } from '../../db/connection.js';
import { integer, nullableText, text, type Row } from '../../db/row.js';

/** 저장하는 값. 하루짜리는 endDate = startDate, 종일이면 시간은 null */
export interface ScheduleFields {
  title: string;
  startDate: string;
  endDate: string;
  allDay: boolean;
  startTime: string | null;
  endTime: string | null;
}

export interface ScheduleRecord extends ScheduleFields {
  id: string;
  teamId: string;
  userId: string;
  nickname: string;
  name: string | null;
  character: Character;
  createdAt: number;
}

export interface ScheduleRepository {
  findById(id: string): ScheduleRecord | null;
  /** [from, to] 날짜 구간과 하루라도 겹치는 그 팀의 일정. 시작일, 종일 먼저, 시작 시간, 만든 순 */
  listOverlapping(teamId: string, from: string, to: string): ScheduleRecord[];
  /** 그 사람이 그 팀에서 startDate가 prefix(YYYY-MM)로 시작하는 일정 수. exceptId는 세지 않는다. */
  countStartingIn(teamId: string, userId: string, monthPrefix: string, exceptId?: string): number;
  insert(entry: { id: string; teamId: string; userId: string; createdAt: number } & ScheduleFields): void;
  update(id: string, fields: ScheduleFields): void;
  delete(id: string): void;

  seenAt(userId: string, teamId: string): number | null;
  markSeen(userId: string, teamId: string, at: number): void;
  /** 그 팀에서 남(userId가 아닌 사람)이 since 뒤에 만든 일정 수 */
  countNewByOthers(teamId: string, userId: string, since: number): number;

  removeUser(userId: string, teamId: string): void;
  removeTeam(teamId: string): void;
}

function toRecord(row: Row): ScheduleRecord {
  return {
    id: text(row, 'id'),
    teamId: text(row, 'team_id'),
    userId: text(row, 'user_id'),
    nickname: text(row, 'nickname'),
    name: nullableText(row, 'name'),
    character: characterSchema.parse(JSON.parse(text(row, 'character'))),
    title: text(row, 'title'),
    startDate: text(row, 'start_date'),
    endDate: text(row, 'end_date'),
    allDay: integer(row, 'all_day') === 1,
    startTime: nullableText(row, 'start_time'),
    endTime: nullableText(row, 'end_time'),
    createdAt: integer(row, 'created_at'),
  };
}

const SELECT_ENTRY = `
  SELECT s.*, u.nickname, u.name, u.character
  FROM schedule_entries s JOIN users u ON u.id = s.user_id`;

const fieldValues = (fields: ScheduleFields): (string | number | null)[] => [
  fields.title,
  fields.startDate,
  fields.endDate,
  fields.allDay ? 1 : 0,
  fields.startTime,
  fields.endTime,
];

const count = (row: Row | undefined): number => (row ? integer(row, 'n') : 0);

export function createScheduleRepository(db: Db): ScheduleRepository {
  return {
    findById: (id) => {
      const row = db.prepare(`${SELECT_ENTRY} WHERE s.id = ?`).get(id);
      return row ? toRecord(row) : null;
    },

    listOverlapping: (teamId, from, to) =>
      db
        .prepare(
          `${SELECT_ENTRY}
           WHERE s.team_id = ? AND s.start_date <= ? AND s.end_date >= ?
           ORDER BY s.start_date ASC, s.all_day DESC, s.start_time ASC, s.created_at ASC, s.rowid ASC`,
        )
        .all(teamId, to, from)
        .map(toRecord),

    countStartingIn: (teamId, userId, monthPrefix, exceptId) =>
      count(
        db
          .prepare(
            `SELECT COUNT(*) AS n FROM schedule_entries
             WHERE team_id = ? AND user_id = ? AND substr(start_date, 1, 7) = ? AND id IS NOT ?`,
          )
          .get(teamId, userId, monthPrefix, exceptId ?? null),
      ),

    insert: (entry) => {
      db.prepare(
        `INSERT INTO schedule_entries (title, start_date, end_date, all_day, start_time, end_time,
                                       id, team_id, user_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(...fieldValues(entry), entry.id, entry.teamId, entry.userId, entry.createdAt);
    },

    update: (id, fields) => {
      db.prepare(
        `UPDATE schedule_entries
         SET title = ?, start_date = ?, end_date = ?, all_day = ?, start_time = ?, end_time = ?
         WHERE id = ?`,
      ).run(...fieldValues(fields), id);
    },

    delete: (id) => {
      db.prepare('DELETE FROM schedule_entries WHERE id = ?').run(id);
    },

    seenAt: (userId, teamId) => {
      const row = db.prepare('SELECT seen_at FROM schedule_seen WHERE user_id = ? AND team_id = ?').get(userId, teamId);
      return row ? integer(row, 'seen_at') : null;
    },

    markSeen: (userId, teamId, at) => {
      db.prepare(
        `INSERT INTO schedule_seen (user_id, team_id, seen_at) VALUES (?, ?, ?)
         ON CONFLICT (user_id, team_id) DO UPDATE SET seen_at = excluded.seen_at`,
      ).run(userId, teamId, at);
    },

    countNewByOthers: (teamId, userId, since) =>
      count(
        db
          .prepare(
            'SELECT COUNT(*) AS n FROM schedule_entries WHERE team_id = ? AND user_id <> ? AND created_at > ?',
          )
          .get(teamId, userId, since),
      ),

    removeUser: (userId, teamId) => {
      db.prepare('DELETE FROM schedule_entries WHERE team_id = ? AND user_id = ?').run(teamId, userId);
      db.prepare('DELETE FROM schedule_seen WHERE team_id = ? AND user_id = ?').run(teamId, userId);
    },

    removeTeam: (teamId) => {
      db.prepare('DELETE FROM schedule_entries WHERE team_id = ?').run(teamId);
      db.prepare('DELETE FROM schedule_seen WHERE team_id = ?').run(teamId);
    },
  };
}
