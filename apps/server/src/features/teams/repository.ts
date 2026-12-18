import type { TeamSummaryDto } from '@deeri/shared';
import type { Db } from '../../db/connection.js';
import { integer, text, type Row } from '../../db/row.js';
import { maskTeamCode } from './maskCode.js';

export interface TeamRecord {
  id: string;
  /** 부서명. 예전 팀은 빈 문자열 */
  department: string;
  name: string;
  code: string;
  /** 팀에는 항상 관리자가 한 명 있다 (NOT NULL). */
  adminUserId: string;
  /** 복후비 관리자. 팀 관리자와 같은 사람일 수도 있다 (NOT NULL). */
  welfareManagerUserId: string;
  /** 자산 관리자. 규칙은 복후비 관리자와 같다 (NOT NULL). */
  assetManagerUserId: string;
  /** 주차 관리자. 규칙은 복후비 관리자와 같다 (NOT NULL). */
  parkingManagerUserId: string;
  /** 주간보고서 관리자. 규칙은 복후비 관리자와 같다 (NOT NULL). */
  weeklyReportManagerUserId: string;
  createdAt: number;
}

function toTeam(row: Row): TeamRecord {
  return {
    id: text(row, 'id'),
    department: text(row, 'department'),
    name: text(row, 'name'),
    code: text(row, 'code'),
    adminUserId: text(row, 'admin_user_id'),
    welfareManagerUserId: text(row, 'welfare_manager_user_id'),
    assetManagerUserId: text(row, 'asset_manager_user_id'),
    parkingManagerUserId: text(row, 'parking_manager_user_id'),
    weeklyReportManagerUserId: text(row, 'weekly_report_manager_user_id'),
    createdAt: integer(row, 'created_at'),
  };
}

export interface TeamRepository {
  findById(id: string): TeamRecord | null;
  /** 코드 전체가 정확히 일치할 때만 찾는다. (가입 요청, 새 코드 중복 확인) */
  findByCode(code: string): TeamRecord | null;
  insert(team: TeamRecord): void;
  /** 부서명·팀명 고치기 */
  rename(id: string, names: { department: string; name: string }): void;
  setAdmin(id: string, adminUserId: string): void;
  setWelfareManager(id: string, userId: string): void;
  setAssetManager(id: string, userId: string): void;
  setParkingManager(id: string, userId: string): void;
  setWeeklyReportManager(id: string, userId: string): void;
  listIds(): string[];
  /** 이 팀을 가리키는 사용자·가입 요청이 남아 있으면 외래 키 때문에 실패한다. */
  delete(id: string): void;
  /** 부서명이나 팀명에 query가 들어 있는 팀의 수 (대소문자 무시). 코드로는 찾을 수 없다. */
  countMatching(query: string): number;
  /** countMatching과 같은 조건의 한 쪽. 부서명, 팀명, id 순이라 쪽이 섞이지 않는다. 코드는 가려서 돌려준다. */
  searchMatching(query: string, page: { limit: number; offset: number }): TeamSummaryDto[];
}

/**
 * 부서명 또는 팀명 부분 일치. LIKE가 아니라 instr이라 %, _, \ 가 와일드카드가 아닌 글자 그대로 비교된다
 * (이스케이프할 것이 없다). 팀 코드는 조건에 들어가지 않는다.
 */
const MATCHES = '(instr(lower(department), lower(?)) > 0 OR instr(lower(name), lower(?)) > 0)';

export function createTeamRepository(db: Db): TeamRepository {
  return {
    findById: (id) => {
      const row = db.prepare('SELECT * FROM teams WHERE id = ?').get(id);
      return row ? toTeam(row) : null;
    },

    findByCode: (code) => {
      const row = db.prepare('SELECT * FROM teams WHERE code = ?').get(code);
      return row ? toTeam(row) : null;
    },

    insert: (team) => {
      db.prepare(
        `INSERT INTO teams (id, department, name, code, admin_user_id, welfare_manager_user_id,
                            asset_manager_user_id, parking_manager_user_id, weekly_report_manager_user_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        team.id,
        team.department,
        team.name,
        team.code,
        team.adminUserId,
        team.welfareManagerUserId,
        team.assetManagerUserId,
        team.parkingManagerUserId,
        team.weeklyReportManagerUserId,
        team.createdAt,
      );
    },

    rename: (id, { department, name }) => {
      db.prepare('UPDATE teams SET department = ?, name = ? WHERE id = ?').run(department, name, id);
    },

    setAdmin: (id, adminUserId) => {
      db.prepare('UPDATE teams SET admin_user_id = ? WHERE id = ?').run(adminUserId, id);
    },

    setWelfareManager: (id, userId) => {
      db.prepare('UPDATE teams SET welfare_manager_user_id = ? WHERE id = ?').run(userId, id);
    },

    setAssetManager: (id, userId) => {
      db.prepare('UPDATE teams SET asset_manager_user_id = ? WHERE id = ?').run(userId, id);
    },

    setParkingManager: (id, userId) => {
      db.prepare('UPDATE teams SET parking_manager_user_id = ? WHERE id = ?').run(userId, id);
    },

    setWeeklyReportManager: (id, userId) => {
      db.prepare('UPDATE teams SET weekly_report_manager_user_id = ? WHERE id = ?').run(userId, id);
    },

    listIds: () =>
      db
        .prepare('SELECT id FROM teams ORDER BY created_at ASC, id ASC')
        .all()
        .map((row) => text(row, 'id')),

    delete: (id) => {
      db.prepare('DELETE FROM teams WHERE id = ?').run(id);
    },

    countMatching: (query) => {
      const row = db.prepare(`SELECT COUNT(*) AS n FROM teams WHERE ${MATCHES}`).get(query, query);
      return row ? integer(row, 'n') : 0;
    },

    searchMatching: (query, { limit, offset }) =>
      db
        .prepare(
          `SELECT id, department, name, code,
                  (SELECT COUNT(*) FROM users u WHERE u.team_id = teams.id) AS member_count
           FROM teams
           WHERE ${MATCHES}
           ORDER BY department ASC, name ASC, id ASC
           LIMIT ? OFFSET ?`,
        )
        .all(query, query, limit, offset)
        .map((row) => ({
          id: text(row, 'id'),
          department: text(row, 'department'),
          name: text(row, 'name'),
          maskedCode: maskTeamCode(text(row, 'code')),
          memberCount: integer(row, 'member_count'),
        })),
  };
}
