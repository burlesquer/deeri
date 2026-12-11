import type { PostCommit, TeamParkingHooks } from '../teams/service.js';
import type { ParkingAccountRepository } from './accountRepository.js';
import type { ParkingRequestRepository } from './requestRepository.js';

const NOTHING_AFTER_COMMIT: PostCommit = () => undefined;

/**
 * 사람이 팀을 떠나거나 팀이 없어질 때 주차 자료를 지운다. 호출한 쪽 트랜잭션 안에서 돈다.
 * 떠나는 사람의 신청은 지우고, 그 사람이 승인·반려·적용 취소했거나 '적용 중'·'취소 중'으로 잡아 둔 신청은 남기되 그 사람의 이름만 비운다.
 * 주차 관리자가 바뀌면 아이파킹 계정 상태와 현황을 지운다(새 관리자가 자기 PC에서 다시 인증한다). 대기 중인 신청은 남는다.
 */
export function createParkingTeamHooks(
  accounts: ParkingAccountRepository,
  requests: ParkingRequestRepository,
): TeamParkingHooks {
  return {
    managerChanged(teamId) {
      accounts.remove(teamId);
    },

    removeUser(userId, teamId) {
      requests.removeUser(userId, teamId);
      return NOTHING_AFTER_COMMIT;
    },

    removeTeam(teamId) {
      requests.removeTeam(teamId);
      accounts.remove(teamId);
      return NOTHING_AFTER_COMMIT;
    },
  };
}
