import type { Db } from '../../db/connection.js';
import { integer, nullableText, text } from '../../db/row.js';

/** 팀이 등록한 슬랙 봇. 토큰은 암호화된 값이다. */
export interface TeamSlackRecord {
  teamId: string;
  tokenEnc: string;
  /** 가려서 보여 줄 토큰 끝 4글자 */
  tokenTail: string;
  botName: string;
  workspace: string;
  verifiedAt: number;
  lastError: string | null;
}

export interface TeamSlackRepository {
  find(teamId: string): TeamSlackRecord | null;
  /** 새 토큰으로 바꾼다. last_error는 지워진다. */
  save(record: Omit<TeamSlackRecord, 'lastError'>): void;
  delete(teamId: string): void;
  /**
   * 그 토큰으로 보낸 결과를 적는다(null이면 지운다). 그 사이 토큰이 바뀌었으면 아무것도 하지 않는다.
   */
  setLastError(teamId: string, tokenEnc: string, error: string | null): void;
}

/** 기능마다 토큰을 따로 저장한다(같은 모양의 표). 복후비·자산·주간보고서 토큰은 서로의 행을 읽지 않는다. */
export type TeamSlackTable = 'welfare_team_slack' | 'asset_team_slack' | 'weekly_report_team_slack';

export function createTeamSlackRepository(
  db: Db,
  table: TeamSlackTable = 'welfare_team_slack',
): TeamSlackRepository {
  return {
    find: (teamId) => {
      const row = db.prepare(`SELECT * FROM ${table} WHERE team_id = ?`).get(teamId);
      if (!row) return null;
      return {
        teamId: text(row, 'team_id'),
        tokenEnc: text(row, 'token_enc'),
        tokenTail: text(row, 'token_tail'),
        botName: text(row, 'bot_name'),
        workspace: text(row, 'workspace'),
        verifiedAt: integer(row, 'verified_at'),
        lastError: nullableText(row, 'last_error'),
      };
    },

    save: (record) => {
      db.prepare(
        `INSERT INTO ${table} (team_id, token_enc, token_tail, bot_name, workspace, verified_at, last_error)
         VALUES (?, ?, ?, ?, ?, ?, NULL)
         ON CONFLICT (team_id) DO UPDATE SET
           token_enc = excluded.token_enc, token_tail = excluded.token_tail,
           bot_name = excluded.bot_name, workspace = excluded.workspace,
           verified_at = excluded.verified_at, last_error = NULL`,
      ).run(
        record.teamId,
        record.tokenEnc,
        record.tokenTail,
        record.botName,
        record.workspace,
        record.verifiedAt,
      );
    },

    delete: (teamId) => {
      db.prepare(`DELETE FROM ${table} WHERE team_id = ?`).run(teamId);
    },

    setLastError: (teamId, tokenEnc, error) => {
      db.prepare(
        `UPDATE ${table} SET last_error = ?
         WHERE team_id = ? AND token_enc = ? AND last_error IS NOT ?`,
      ).run(error, teamId, tokenEnc, error);
    },
  };
}
