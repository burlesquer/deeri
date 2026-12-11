import type { PostCommit, TeamFeatureHooks } from '../teams/service.js';
import type { BoardRepository } from './boardRepository.js';
import type { ScheduleRepository } from './scheduleRepository.js';

const NOTHING_AFTER_COMMIT: PostCommit = () => undefined;

/**
 * 사람이 팀을 떠나거나 팀이 없어질 때 게시판·일정 자료를 지운다. 호출한 쪽 트랜잭션 안에서 돈다.
 * 떠나는 사람의 일정과 읽음·봤음 표시는 지우고(자기 글의 읽음 표시만 남긴다), 글과 댓글은 팀에 남긴다(관리자가 치울 수 있다).
 * 탈퇴로 사람 행이 지워지면 그 사람의 글·댓글은 ON DELETE CASCADE로 함께 지워진다.
 */
export function createTeamSpaceHooks(board: BoardRepository, schedule: ScheduleRepository): TeamFeatureHooks {
  return {
    removeUser(userId, teamId) {
      board.removeReadMarks(userId, teamId);
      schedule.removeUser(userId, teamId);
      return NOTHING_AFTER_COMMIT;
    },

    removeTeam(teamId) {
      board.removeTeam(teamId);
      schedule.removeTeam(teamId);
      return NOTHING_AFTER_COMMIT;
    },
  };
}
