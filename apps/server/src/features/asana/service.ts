import { ASANA_MEETING_LIMITS, type AsanaMeetingNewsDto } from '@deeri/shared';
import { inTransaction, type Db } from '../../db/connection.js';
import type { Clock } from '../../lib/clock.js';
import type { AsanaMeetingRepository } from './repository.js';

export interface AsanaMeetingService {
  /**
   * 앱이 아사나에서 읽은 "내가 참석자인 남의 회의"의 gid를 받아, 아직 보지 않은 것을 돌려준다.
   * 처음이면 모두 본 것으로 적는다. 목록에 없는 gid의 기록은 지운다.
   */
  sync(userId: string, gids: readonly string[]): AsanaMeetingNewsDto;
  /** 회의 하나를 본 것으로 적는다. */
  markSeen(userId: string, gid: string): { ok: true };
}

interface Deps {
  db: Db;
  meetings: AsanaMeetingRepository;
  clock: Clock;
}

export function createAsanaMeetingService({ db, meetings, clock }: Deps): AsanaMeetingService {
  return {
    sync: (userId, gids) =>
      inTransaction(db, () => {
        const current = [...new Set(gids)];
        if (!meetings.started(userId)) {
          meetings.start(userId, clock());
          meetings.markSeen(userId, current, clock());
          return { unseen: [] };
        }
        const seen = new Set(meetings.seenGids(userId));
        const listed = new Set(current);
        meetings.remove(
          userId,
          [...seen].filter((gid) => !listed.has(gid)),
        );
        return { unseen: current.filter((gid) => !seen.has(gid)) };
      }),

    markSeen: (userId, gid) =>
      inTransaction(db, () => {
        // 목록을 올릴 때마다 지난 기록이 지워지므로 보통은 닿지 않는다: 끝없이 적어 넣는 것만 막는다.
        if (meetings.count(userId) < ASANA_MEETING_LIMITS.listMax) meetings.markSeen(userId, [gid], clock());
        return { ok: true as const };
      }),
  };
}
