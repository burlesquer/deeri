import {
  type WeeklyReportOptionsDto,
} from '@deeri/shared';
import type { Db } from '../../db/connection.js';
import { text, type Row } from '../../db/row.js';

export type ProjectOption = WeeklyReportOptionsDto['projects'][number];
export type KindOption = WeeklyReportOptionsDto['kinds'][number];
export type WeekOptions = WeeklyReportOptionsDto;

/**
 * 프로젝트와 업무 구분의 목록. "그 주부터" 쓰는 판으로 저장하고, 어떤 주의 값은 그 주까지의 판 가운데 가장 뒤의 것이다.
 * 이번 주의 판을 고쳐도 지난 주의 것은 그대로다.
 * 업무 구분이 하나도 없던 주만은 그 뒤에 처음 만든 구분을 쓴다. 그러지 않으면 그 주의 정리를 끝낼 길이 없다.
 */
export interface WeeklyReportOptionsRepository {
  at(teamId: string, week: string): WeekOptions;
  save(teamId: string, week: string, options: WeekOptions): void;
  /** week부터 쓰는 모든 판을 change로 바꾼다. week에 판이 없으면 그때 쓰던 것으로 만들어 함께 바꾼다. */
  changeFrom(teamId: string, week: string, change: (options: WeekOptions) => WeekOptions): void;
}

/** 프로젝트도 업무 구분도 관리자가 만들어야 생긴다. */
const EMPTY_OPTIONS: WeekOptions = { projects: [], kinds: [] };

// 넣을 때 스키마로 검증한 값을 그대로 저장한 것이다.
const toOptions = (row: Row): WeekOptions => ({
  projects: JSON.parse(text(row, 'projects')) as ProjectOption[],
  kinds: JSON.parse(text(row, 'kinds')) as KindOption[],
});

export function createWeeklyReportOptionsRepository(db: Db): WeeklyReportOptionsRepository {
  const latest = (teamId: string, week: string): Row | undefined =>
    db
      .prepare(`SELECT * FROM weekly_report_options WHERE team_id = ? AND from_week <= ? ORDER BY from_week DESC LIMIT 1`)
      .get(teamId, week);

  const firstKindsAfter = (teamId: string, week: string): WeekOptions['kinds'] => {
    const row = db
      .prepare(
        `SELECT * FROM weekly_report_options
         WHERE team_id = ? AND from_week > ? AND kinds <> '[]' ORDER BY from_week LIMIT 1`,
      )
      .get(teamId, week);
    return row ? toOptions(row).kinds : [];
  };

  const at = (teamId: string, week: string): WeekOptions => {
    const row = latest(teamId, week);
    const options = row ? toOptions(row) : EMPTY_OPTIONS;
    return options.kinds.length > 0 ? options : { ...options, kinds: firstKindsAfter(teamId, week) };
  };

  const save = (teamId: string, week: string, options: WeekOptions): void => {
    db.prepare(
      `INSERT INTO weekly_report_options (team_id, from_week, projects, kinds) VALUES (?, ?, ?, ?)
       ON CONFLICT (team_id, from_week) DO UPDATE SET projects = excluded.projects, kinds = excluded.kinds`,
    ).run(teamId, week, JSON.stringify(options.projects), JSON.stringify(options.kinds));
  };

  return {
    at,
    save,

    changeFrom: (teamId, week, change) => {
      const later = db
        .prepare('SELECT * FROM weekly_report_options WHERE team_id = ? AND from_week > ?')
        .all(teamId, week)
        .map((row) => ({ week: text(row, 'from_week'), options: toOptions(row) }));
      for (const version of [{ week, options: at(teamId, week) }, ...later]) {
        save(teamId, version.week, change(version.options));
      }
    },
  };
}
