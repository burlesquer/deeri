import { AppError } from '../../lib/errors.js';
import type { UserRecord } from '../auth/userRepository.js';

/** 게시판·일정을 보는 사람. 모든 조회·판단의 기준이 된다. */
export interface Viewer {
  userId: string;
  teamId: string;
  /** 팀에 들어온 때(epoch ms). 안 읽음·새 일정의 바닥 기준 */
  joinedAt: number;
  /** 팀 관리자: 남의 글·댓글을 지울 수 있다. */
  isAdmin: boolean;
}

/** 팀이 없으면 NOT_IN_TEAM */
export function viewerOf(user: UserRecord): Viewer {
  const membership = user.membership;
  if (!membership) throw new AppError('NOT_IN_TEAM');
  return {
    userId: user.id,
    teamId: membership.teamId,
    joinedAt: membership.joinedAt,
    isAdmin: membership.role === 'admin',
  };
}

/** `닉네임 (이름)` 또는 이름이 없으면 닉네임 */
export function authorLabelOf(person: { nickname: string; name: string | null }): string {
  return person.name ? `${person.nickname} (${person.name})` : person.nickname;
}

export const toIso = (ms: number): string => new Date(ms).toISOString();
