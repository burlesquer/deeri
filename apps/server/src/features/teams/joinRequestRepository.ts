import { characterSchema, type JoinRequestDto } from '@deeri/shared';
import type { Db } from '../../db/connection.js';
import { integer, text } from '../../db/row.js';

export interface JoinRequestRecord {
  userId: string;
  teamId: string;
  requestedAt: number;
}

export interface JoinRequestRepository {
  findByUser(userId: string): JoinRequestRecord | null;
  /** 사용자당 대기 요청은 하나뿐이다(PRIMARY KEY). 이전 요청이 있으면 대체한다. */
  replace(request: JoinRequestRecord): void;
  /** 지운 것이 있으면 true */
  deleteByUser(userId: string): boolean;
  deleteByTeam(teamId: string): void;
  /** 오래된 요청 먼저 */
  listByTeam(teamId: string): JoinRequestDto[];
}

export function createJoinRequestRepository(db: Db): JoinRequestRepository {
  return {
    findByUser: (userId) => {
      const row = db.prepare('SELECT * FROM team_join_requests WHERE user_id = ?').get(userId);
      if (!row) return null;
      return {
        userId: text(row, 'user_id'),
        teamId: text(row, 'team_id'),
        requestedAt: integer(row, 'requested_at'),
      };
    },

    replace: (request) => {
      db.prepare(
        'INSERT OR REPLACE INTO team_join_requests (user_id, team_id, requested_at) VALUES (?, ?, ?)',
      ).run(request.userId, request.teamId, request.requestedAt);
    },

    deleteByUser: (userId) =>
      Number(db.prepare('DELETE FROM team_join_requests WHERE user_id = ?').run(userId).changes) > 0,

    deleteByTeam: (teamId) => {
      db.prepare('DELETE FROM team_join_requests WHERE team_id = ?').run(teamId);
    },

    listByTeam: (teamId) =>
      db
        .prepare(
          `SELECT u.id, u.nickname, u.slack_id, u.character, r.requested_at
           FROM team_join_requests r JOIN users u ON u.id = r.user_id
           WHERE r.team_id = ?
           ORDER BY r.requested_at ASC, r.rowid ASC`,
        )
        .all(teamId)
        .map((row) => ({
          userId: text(row, 'id'),
          nickname: text(row, 'nickname'),
          slackId: text(row, 'slack_id'),
          character: characterSchema.parse(JSON.parse(text(row, 'character'))),
          requestedAt: new Date(integer(row, 'requested_at')).toISOString(),
        })),
  };
}
