import type { Db } from '../../db/connection.js';
import type { CollectionState } from './collectionState.js';
import type { PostCommit, TeamAssetHooks } from '../teams/service.js';

/** 팀에 걸린 팀 자산 자료 (모두 team_id 컬럼이 있다). 확인 행은 취합보다 먼저 지운다. */
const TEAM_TABLES = [
  'asset_items',
  'asset_submissions',
  'asset_collections',
  'asset_options',
  'asset_team_slack',
] as const;

const NOTHING_AFTER_COMMIT: PostCommit = () => undefined;

/**
 * 사람이 팀을 떠나거나 팀이 없어질 때 팀 자산 자료를 지운다. 호출한 쪽 트랜잭션 안에서 돈다.
 * 떠나는 사람의 내 자산과 확인 기록은 지우고(취합 대상에서 빠진다), 공용 자산은 팀에 남긴다.
 * 자산 관리자가 바뀌면 공용 자산이 이전 자산 관리자의 목록에서 새 자산 관리자의 목록으로 옮겨 가므로, 두 사람의 목록이 바뀐 것으로 친다.
 */
export function createAssetTeamHooks(db: Db, state: Pick<CollectionState, 'listChanged'>): TeamAssetHooks {
  return {
    managerChanged(teamId, { from, to }) {
      state.listChanged(teamId, from);
      state.listChanged(teamId, to);
    },

    removeUser(userId, teamId) {
      db.prepare('DELETE FROM asset_items WHERE team_id = ? AND owner_user_id = ?').run(teamId, userId);
      db.prepare('DELETE FROM asset_submissions WHERE team_id = ? AND user_id = ?').run(teamId, userId);
      return NOTHING_AFTER_COMMIT;
    },

    removeTeam(teamId) {
      for (const table of TEAM_TABLES) {
        db.prepare(`DELETE FROM ${table} WHERE team_id = ?`).run(teamId);
      }
      return NOTHING_AFTER_COMMIT;
    },
  };
}
