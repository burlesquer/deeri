import type { Db } from '../../db/connection.js';
import { integer, nullableText, text, type Row } from '../../db/row.js';

/** 관리자가 그 주에 프로젝트 하나에 대해 정한 것 */
export interface Arrangement {
  /** 그 주만 따로 고른 업무 구분. 고르지 않았으면 null(프로젝트의 기본 구분) */
  kindId: string | null;
}

/** 프로젝트 하나에서 한 사람을 가리키는 값 */
export const personKeyOf = (projectKey: string, userId: string): string => JSON.stringify([projectKey, userId]);

export interface DraftRecord {
  now: string;
  next: string;
  issue: string;
  /** 쓸 때 본 바탕 글의 지문 */
  source: string;
  done: boolean;
}

export interface CompileRepository {
  arrangements(teamId: string, week: string): ReadonlyMap<string, Arrangement>;
  saveArrangement(teamId: string, week: string, key: string, arrangement: Arrangement): void;
  /** 프로젝트에서 한 사람의 글을 고친 것. 열쇠는 personKeyOf */
  personDrafts(teamId: string, week: string): ReadonlyMap<string, DraftRecord>;
  savePersonDraft(teamId: string, week: string, projectKey: string, userId: string, draft: DraftRecord): void;
  /** 업무 구분별 요약. 열쇠는 구분 id */
  kindDrafts(teamId: string, week: string): ReadonlyMap<string, DraftRecord>;
  saveKindDraft(teamId: string, week: string, kindId: string, draft: DraftRecord): void;
  /**
   * 직접 입력한 프로젝트가 목록의 프로젝트가 되었다: week의 구분과 쓴 글을 새 key로 옮긴다.
   * 새 key에 이미 있는 것은 그대로 두고 옛 key의 것을 버린다.
   */
  moveKey(teamId: string, week: string, from: string, to: string): void;
}

const KIND_SCOPE = 'kind';

function toDraft(row: Row): DraftRecord {
  return {
    now: text(row, 'now_text'),
    next: text(row, 'next_text'),
    issue: text(row, 'issue'),
    source: text(row, 'source'),
    done: integer(row, 'done') === 1,
  };
}

export function createCompileRepository(db: Db): CompileRepository {
  const arrangements = (teamId: string, week: string): ReadonlyMap<string, Arrangement> =>
    new Map(
      db
        .prepare('SELECT * FROM weekly_report_arrangements WHERE team_id = ? AND week_start = ?')
        .all(teamId, week)
        .map((row) => [text(row, 'project_key'), { kindId: nullableText(row, 'kind_id') }]),
    );

  return {
    arrangements,

    saveArrangement: (teamId, week, key, { kindId }) => {
      db.prepare(
        `INSERT INTO weekly_report_arrangements (team_id, week_start, project_key, kind_id)
         VALUES (?, ?, ?, ?)
         ON CONFLICT (team_id, week_start, project_key) DO UPDATE SET kind_id = excluded.kind_id`,
      ).run(teamId, week, key, kindId);
    },

    personDrafts: (teamId, week) =>
      new Map(
        db
          .prepare('SELECT * FROM weekly_report_person_drafts WHERE team_id = ? AND week_start = ?')
          .all(teamId, week)
          .map((row) => [personKeyOf(text(row, 'project_key'), text(row, 'user_id')), toDraft(row)]),
      ),

    savePersonDraft: (teamId, week, projectKey, userId, draft) => {
      db.prepare(
        `INSERT INTO weekly_report_person_drafts
           (team_id, week_start, project_key, user_id, now_text, next_text, issue, source, done)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (team_id, week_start, project_key, user_id) DO UPDATE SET
           now_text = excluded.now_text, next_text = excluded.next_text, issue = excluded.issue,
           source = excluded.source, done = excluded.done`,
      ).run(teamId, week, projectKey, userId, draft.now, draft.next, draft.issue, draft.source, draft.done ? 1 : 0);
    },

    kindDrafts: (teamId, week) =>
      new Map(
        db
          .prepare('SELECT * FROM weekly_report_drafts WHERE team_id = ? AND week_start = ? AND scope = ?')
          .all(teamId, week, KIND_SCOPE)
          .map((row) => [text(row, 'target'), toDraft(row)]),
      ),

    saveKindDraft: (teamId, week, kindId, draft) => {
      db.prepare(
        `INSERT INTO weekly_report_drafts (team_id, week_start, scope, target, now_text, next_text, issue, source, done)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (team_id, week_start, scope, target) DO UPDATE SET
           now_text = excluded.now_text, next_text = excluded.next_text, issue = excluded.issue,
           source = excluded.source, done = excluded.done`,
      ).run(teamId, week, KIND_SCOPE, kindId, draft.now, draft.next, draft.issue, draft.source, draft.done ? 1 : 0);
    },

    moveKey: (teamId, week, from, to) => {
      const inWeek = 'team_id = ? AND week_start = ?';
      db.prepare(`UPDATE OR IGNORE weekly_report_arrangements SET project_key = ? WHERE ${inWeek} AND project_key = ?`).run(
        to,
        teamId,
        week,
        from,
      );
      db.prepare(`DELETE FROM weekly_report_arrangements WHERE ${inWeek} AND project_key = ?`).run(teamId, week, from);
      const ofProject = `${inWeek} AND project_key = ?`;
      db.prepare(`UPDATE OR IGNORE weekly_report_person_drafts SET project_key = ? WHERE ${ofProject}`).run(to, teamId, week, from);
      db.prepare(`DELETE FROM weekly_report_person_drafts WHERE ${ofProject}`).run(teamId, week, from);
    },
  };
}
