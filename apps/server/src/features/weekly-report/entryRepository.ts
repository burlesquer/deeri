import type { WeeklyReportEntryDto, WeeklyReportEntryStatus } from '@deeri/shared';
import type { Db } from '../../db/connection.js';
import { integer, nullableInteger, nullableText, text, type Row } from '../../db/row.js';

export type EntryFields = Omit<WeeklyReportEntryDto, 'id'>;

export interface EntryRecord extends WeeklyReportEntryDto {
  teamId: string;
  userId: string;
  week: string;
  createdAt: number;
}

/** 업무. 언제나 적은 순서로 준다. */
export interface EntryRepository {
  findById(id: string): EntryRecord | null;
  listOf(teamId: string, week: string, userId: string): EntryRecord[];
  listByWeek(teamId: string, week: string): EntryRecord[];
  /** week보다 앞이고 그 사람의 업무가 있는 가장 가까운 주 */
  latestWeekBefore(teamId: string, userId: string, week: string): string | null;
  insert(entry: EntryRecord): void;
  update(id: string, fields: EntryFields): void;
  delete(id: string): void;
  /** week부터의 업무 가운데 목록의 그 프로젝트인 것의 이름을 바꾼다. */
  renameProject(teamId: string, fromWeek: string, project: { id: string; name: string }): void;
  /** week부터의 직접 입력 업무 */
  listDirectFrom(teamId: string, fromWeek: string): EntryRecord[];
  /** 직접 입력한 업무를 목록의 프로젝트로 옮겨 적는다. */
  linkProject(id: string, project: { id: string; name: string }): void;
}

function toEntry(row: Row): EntryRecord {
  return {
    id: text(row, 'id'),
    teamId: text(row, 'team_id'),
    userId: text(row, 'user_id'),
    week: text(row, 'week_start'),
    projectId: nullableText(row, 'project_id'),
    projectName: text(row, 'project_name'),
    now: text(row, 'now_text'),
    next: text(row, 'next_text'),
    // CHECK로 두 값만 들어간다.
    status: text(row, 'status') as WeeklyReportEntryStatus,
    progress: nullableInteger(row, 'progress'),
    issue: text(row, 'issue'),
    createdAt: integer(row, 'created_at'),
  };
}

const WRITTEN_ORDER = 'ORDER BY created_at ASC, rowid ASC';

export function createEntryRepository(db: Db): EntryRepository {
  const select = (where: string, ...params: string[]): EntryRecord[] =>
    db.prepare(`SELECT * FROM weekly_report_entries WHERE ${where} ${WRITTEN_ORDER}`).all(...params).map(toEntry);

  return {
    findById: (id) => select('id = ?', id)[0] ?? null,
    listOf: (teamId, week, userId) => select('team_id = ? AND week_start = ? AND user_id = ?', teamId, week, userId),
    listByWeek: (teamId, week) => select('team_id = ? AND week_start = ?', teamId, week),
    listDirectFrom: (teamId, fromWeek) => select('team_id = ? AND week_start >= ? AND project_id IS NULL', teamId, fromWeek),

    latestWeekBefore: (teamId, userId, week) => {
      const row = db
        .prepare(
          `SELECT MAX(week_start) AS week FROM weekly_report_entries
           WHERE team_id = ? AND user_id = ? AND week_start < ?`,
        )
        .get(teamId, userId, week);
      return row ? nullableText(row, 'week') : null;
    },

    insert: (entry) => {
      db.prepare(
        `INSERT INTO weekly_report_entries
           (id, team_id, user_id, week_start, project_id, project_name, now_text, next_text, status, progress, issue, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        entry.id,
        entry.teamId,
        entry.userId,
        entry.week,
        entry.projectId,
        entry.projectName,
        entry.now,
        entry.next,
        entry.status,
        entry.progress,
        entry.issue,
        entry.createdAt,
      );
    },

    update: (id, fields) => {
      db.prepare(
        `UPDATE weekly_report_entries SET project_id = ?, project_name = ?, now_text = ?, next_text = ?,
           status = ?, progress = ?, issue = ? WHERE id = ?`,
      ).run(
        fields.projectId,
        fields.projectName,
        fields.now,
        fields.next,
        fields.status,
        fields.progress,
        fields.issue,
        id,
      );
    },

    delete: (id) => {
      db.prepare('DELETE FROM weekly_report_entries WHERE id = ?').run(id);
    },

    renameProject: (teamId, fromWeek, project) => {
      db.prepare(
        'UPDATE weekly_report_entries SET project_name = ? WHERE team_id = ? AND week_start >= ? AND project_id = ?',
      ).run(project.name, teamId, fromWeek, project.id);
    },

    linkProject: (id, project) => {
      db.prepare('UPDATE weekly_report_entries SET project_id = ?, project_name = ? WHERE id = ?').run(
        project.id,
        project.name,
        id,
      );
    },
  };
}
