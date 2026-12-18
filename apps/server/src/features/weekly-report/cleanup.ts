import type { Db } from '../../db/connection.js';
import type { Clock } from '../../lib/clock.js';
import { memberOf, type CollectionBook } from '../collections/book.js';
import type { PostCommit, TeamFeatureHooks } from '../teams/service.js';
import { currentWeek } from './week.js';

/** 팀에 걸린 주간보고서 자료 (모두 team_id 컬럼이 있다) */
const TEAM_TABLES = [
  'weekly_report_entries',
  'weekly_report_arrangements',
  'weekly_report_drafts',
  'weekly_report_person_drafts',
  'weekly_report_options',
  'weekly_report_team_slack',
] as const;

const NOTHING_AFTER_COMMIT: PostCommit = () => undefined;

/**
 * 사람이 팀을 떠나거나 팀이 없어질 때의 주간보고서 자료. 호출한 쪽 트랜잭션 안에서 돈다.
 * 떠난 사람의 지난 주 업무와 서명은 남긴다(지난 취합을 다시 볼 수 있어야 한다).
 * 이번 주 업무는 서명해 낸 것만 남기고, 아직 내지 않은 것은 지운다.
 */
export function createWeeklyReportTeamHooks(db: Db, book: CollectionBook, clock: Clock): TeamFeatureHooks {
  return {
    removeUser(userId, teamId) {
      const week = currentWeek(clock());
      if (memberOf(book.current(teamId, week), userId)?.status !== 'signed') {
        db.prepare('DELETE FROM weekly_report_entries WHERE team_id = ? AND user_id = ? AND week_start >= ?').run(
          teamId,
          userId,
          week,
        );
      }
      book.memberLeft(teamId, userId);
      return NOTHING_AFTER_COMMIT;
    },

    removeTeam(teamId) {
      for (const table of TEAM_TABLES) db.prepare(`DELETE FROM ${table} WHERE team_id = ?`).run(teamId);
      book.removeTeam(teamId);
      return NOTHING_AFTER_COMMIT;
    },
  };
}
