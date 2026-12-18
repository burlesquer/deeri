import { inTransaction, type Db } from '../../src/db/connection.js';
import { SEED_USER_SQL } from './plan.js';

export interface Handover {
  teamName: string;
  newAdminLoginId: string;
}

export interface ClearCounts {
  /** 지운 시드 계정 */
  users: number;
  /** 지운 시드 팀 */
  teams: number;
  /** 시드가 아닌 멤버가 있어 지우지 않고, 가장 오래된 실제 멤버에게 관리자를 넘긴 팀 */
  handedOver: Handover[];
  /** 지워진 시드 팀에 걸려 있던, 시드가 아닌 사용자의 가입 요청 */
  realRequestsRemoved: number;
}

/** 팀 관리자와 별개로 한 사람을 가리키는 역할 컬럼 */
const MANAGER_COLUMNS = [
  'welfare_manager_user_id',
  'asset_manager_user_id',
  'parking_manager_user_id',
  'weekly_report_manager_user_id',
] as const;
const SEED_USER_IDS = `SELECT id FROM users WHERE ${SEED_USER_SQL}`;
const count = (db: Db, sql: string, ...params: string[]): number =>
  Number(db.prepare(sql).get(...params)?.['n'] ?? 0);

/** 시드 계정이 관리하는 팀을 정리한다. 실제 멤버가 있으면 팀을 남기고 관리자만 넘긴다. */
function releaseTeam(db: Db, teamId: string, teamName: string, counts: ClearCounts): void {
  const heir = db
    .prepare(
      `SELECT id, login_id FROM users
       WHERE team_id = ? AND NOT ${SEED_USER_SQL}
       ORDER BY joined_at ASC, rowid ASC LIMIT 1`,
    )
    .get(teamId);
  if (heir) {
    db.prepare('UPDATE teams SET admin_user_id = ? WHERE id = ?').run(String(heir['id']), teamId);
    // 복후비·자산·주차·주간보고서 관리자도 시드 계정이었다면 함께 넘긴다. (지워질 계정을 가리키면 외래 키에 걸린다.)
    for (const column of MANAGER_COLUMNS) {
      db.prepare(
        `UPDATE teams SET ${column} = ? WHERE id = ? AND ${column} IN (${SEED_USER_IDS})`,
      ).run(String(heir['id']), teamId);
    }
    counts.handedOver.push({ teamName, newAdminLoginId: String(heir['login_id']) });
    return;
  }
  counts.realRequestsRemoved += count(
    db,
    `SELECT COUNT(*) AS n FROM team_join_requests
     WHERE team_id = ? AND user_id NOT IN (${SEED_USER_IDS})`,
    teamId,
  );
  db.prepare('DELETE FROM team_join_requests WHERE team_id = ?').run(teamId);
  db.prepare('UPDATE users SET team_id = NULL, joined_at = NULL WHERE team_id = ?').run(teamId);
  db.prepare('DELETE FROM teams WHERE id = ?').run(teamId);
  counts.teams += 1;
}

/**
 * 시드 계정과, 그 계정에 딸린 것만 지운다: 관리하던 팀, 가입 요청, 세션, 한도 기록.
 * 시드가 아닌 계정과 그 팀은 건드리지 않는다. 여러 번 실행해도 안전하다.
 */
export function clearSeed(db: Db): ClearCounts {
  return inTransaction(db, () => {
    const counts: ClearCounts = { users: 0, teams: 0, handedOver: [], realRequestsRemoved: 0 };
    // 주차 관리자가 시드 계정인 팀은 주차 관리자가 바뀐다: 서버가 하듯 아이파킹 계정 상태와 현황을 지운다.
    db.prepare(
      `DELETE FROM parking_accounts
       WHERE team_id IN (SELECT id FROM teams WHERE parking_manager_user_id IN (${SEED_USER_IDS}))`,
    ).run();
    const seedTeams = db
      .prepare(`SELECT id, name FROM teams WHERE admin_user_id IN (${SEED_USER_IDS})`)
      .all();
    for (const team of seedTeams) releaseTeam(db, String(team['id']), String(team['name']), counts);

    // 실제 팀의 복후비·자산·주차·주간보고서 관리자가 시드 계정이면 그 팀의 관리자에게 돌려준다.
    for (const column of MANAGER_COLUMNS) {
      db.prepare(
        `UPDATE teams SET ${column} = admin_user_id WHERE ${column} IN (${SEED_USER_IDS})`,
      ).run();
    }

    // 사용자 행에 걸려 있지 않은 기록(로그인 실패, 인증번호)은 직접 지운다. 나머지는 사용자 삭제에 따라 지워진다.
    db.prepare(
      `DELETE FROM login_failures
       WHERE login_key IN (SELECT login_id_lower FROM users WHERE ${SEED_USER_SQL})`,
    ).run();
    for (const table of ['verification_codes', 'verification_tokens', 'verification_events']) {
      db.prepare(
        `DELETE FROM ${table} WHERE slack_id IN (SELECT slack_id FROM users WHERE ${SEED_USER_SQL})`,
      ).run();
    }
    counts.users = Number(db.prepare(`DELETE FROM users WHERE ${SEED_USER_SQL}`).run().changes);
    return counts;
  });
}
