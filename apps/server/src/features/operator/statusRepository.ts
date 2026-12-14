import { clientOsSchema, type ClientOs } from '@deeri/shared';
import type { Db } from '../../db/connection.js';
import { integer, text } from '../../db/row.js';

export interface TeamHeadcountRecord {
  id: string;
  department: string;
  name: string;
  adminNickname: string;
  memberCount: number;
}

/** 운영 화면의 현황에 쓰는 집계. 수와 팀 이름, 관리자 닉네임, 팀원이 알린 앱 버전뿐이다: 결제 내역·캡처·카드번호·글은 읽지 않는다. */
export interface OperatorStatusRepository {
  teamCount(): number;
  userCount(): number;
  /** since(ms) 뒤에 알린 기기 모두. 알린 때는 거르는 데만 쓰고 돌려주지 않는다. */
  freshClients(since: number): ClientRecord[];
  /** 인원이 많은 팀 먼저, 같으면 이름순 */
  teamsPage(page: { limit: number; offset: number }): TeamHeadcountRecord[];
  team(id: string): { department: string; name: string; memberCount: number } | null;
  /** 팀원의 계정 번호. 관리자 먼저, 그다음 가입 순 */
  teamMemberIdsPage(teamId: string, page: { limit: number; offset: number }): string[];
}

export interface ClientRecord {
  userId: string;
  os: ClientOs;
  version: string;
}

export function createOperatorStatusRepository(db: Db): OperatorStatusRepository {
  const countOf = (table: 'teams' | 'users'): number => {
    const row = db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get();
    return row ? integer(row, 'n') : 0;
  };

  return {
    teamCount: () => countOf('teams'),
    userCount: () => countOf('users'),

    // 누가 언제 앱을 썼는지는 운영자에게도 보이지 않는다: reported_at은 여기서 거르는 데만 쓴다.
    freshClients: (since) =>
      db
        .prepare('SELECT user_id, os, version FROM client_versions WHERE reported_at > ?')
        .all(since)
        .map((row) => ({
          userId: text(row, 'user_id'),
          os: clientOsSchema.parse(text(row, 'os')),
          version: text(row, 'version'),
        })),

    teamsPage: ({ limit, offset }) =>
      db
        .prepare(
          `SELECT t.id, t.department, t.name,
                  COALESCE((SELECT a.nickname FROM users a WHERE a.id = t.admin_user_id), '') AS admin_nickname,
                  (SELECT COUNT(*) FROM users m WHERE m.team_id = t.id) AS member_count
           FROM teams t ORDER BY member_count DESC, t.department ASC, t.name ASC, t.rowid ASC LIMIT ? OFFSET ?`,
        )
        .all(limit, offset)
        .map((row) => ({
          id: text(row, 'id'),
          department: text(row, 'department'),
          name: text(row, 'name'),
          adminNickname: text(row, 'admin_nickname'),
          memberCount: integer(row, 'member_count'),
        })),

    team: (id) => {
      const row = db
        .prepare(
          `SELECT t.department, t.name, (SELECT COUNT(*) FROM users m WHERE m.team_id = t.id) AS member_count
           FROM teams t WHERE t.id = ?`,
        )
        .get(id);
      if (!row) return null;
      return { department: text(row, 'department'), name: text(row, 'name'), memberCount: integer(row, 'member_count') };
    },

    teamMemberIdsPage: (teamId, { limit, offset }) =>
      db
        .prepare(
          `SELECT u.id FROM users u JOIN teams t ON t.id = u.team_id
           WHERE u.team_id = ?
           ORDER BY (t.admin_user_id = u.id) DESC, u.joined_at ASC, u.rowid ASC LIMIT ? OFFSET ?`,
        )
        .all(teamId, limit, offset)
        .map((row) => text(row, 'id')),
  };
}
