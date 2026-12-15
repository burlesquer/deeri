import { ASANA_MEETING_LIMITS, type AsanaMeetingNewsDto } from '@deeri/shared';
import type { AsanaBooking, AsanaNews, AsanaStatus } from '../../common/asana';
import { ok, type Result } from '../../common/result';

/** 방금 아사나에서 읽은 목록을 다시 쓰는 시간. 메뉴를 열고 곧바로 화면을 열거나 회의를 하나씩 눌러 볼 때 아사나를 거듭 부르지 않는다. */
export const ASANA_NEWS_REUSE_MS = 20_000;

export interface AsanaNewsOptions {
  /** 이 PC의 아사나 계정 상태. 아사나에 묻지 않는다. */
  status: (userId: string) => Promise<AsanaStatus>;
  /** 아직 끝나지 않은 내 회의(가까운 것 먼저). 아사나에 묻는다. */
  mine: (userId: string) => Promise<Result<readonly AsanaBooking[]>>;
  /** Deeri 서버: 참석 회의의 gid를 올리고 아직 보지 않은 것을 받는다. */
  sync: (gids: readonly string[]) => Promise<Result<AsanaMeetingNewsDto>>;
  /** Deeri 서버: 회의 하나를 본 것으로 적는다. */
  markSeen: (gid: string) => Promise<Result<{ ok: true }>>;
  /** 느낌표가 달라졌다: 두 창이 다시 받게 한다. */
  onChanged: () => void;
  now?: () => number;
}

export interface AsanaNewsService {
  /** 새로 참석하게 된 회의(남이 담당자이고 내가 참석자인, 아직 보지 않은 회의) */
  news(userId: string): Promise<Result<AsanaNews>>;
  seen(userId: string, gid: string): Promise<Result<{ ok: true }>>;
  /** 계정이 바뀌었다: 읽어 둔 목록을 버린다. */
  forget(userId: string): void;
}

interface Remembered {
  gids: readonly string[];
  at: number;
}

const attendingGids = (bookings: readonly AsanaBooking[]): string[] =>
  bookings
    .filter((booking) => booking.attending && !booking.mine)
    .map((booking) => booking.gid)
    .slice(0, ASANA_MEETING_LIMITS.listMax);

/**
 * 아사나 느낌표의 바탕. 아사나에서 읽은 참석 회의의 gid만 Deeri 서버에 올린다: 토큰도 제목도 시간도 올리지 않는다.
 * 무엇을 봤는지는 서버가 계정별로 기억한다.
 */
export function createAsanaNews({ status, mine, sync, markSeen, onChanged, now = Date.now }: AsanaNewsOptions): AsanaNewsService {
  const remembered = new Map<string, Remembered>();
  /** 지금 아사나에서 읽는 중인 요청. 두 창이 같은 때에 물으면 한 번만 읽는다. */
  const reading = new Map<string, Promise<Result<readonly string[]>>>();

  const readFromAsana = async (userId: string): Promise<Result<readonly string[]>> => {
    const bookings = await mine(userId);
    if (!bookings.ok) return bookings;
    return ok(attendingGids(bookings.data));
  };

  const readGids = (userId: string): Promise<Result<readonly string[]>> => {
    const kept = remembered.get(userId);
    if (kept && now() - kept.at < ASANA_NEWS_REUSE_MS) return Promise.resolve(ok(kept.gids));
    const running = reading.get(userId);
    if (running) return running;
    const started = readFromAsana(userId)
      .then((gids) => {
        // 읽는 사이 계정이 바뀌었으면(forget) 이 목록은 남의 것일 수 있다: 기억하지 않는다.
        if (gids.ok && reading.get(userId) === started) remembered.set(userId, { gids: gids.data, at: now() });
        return gids;
      })
      .finally(() => {
        if (reading.get(userId) === started) reading.delete(userId);
      });
    reading.set(userId, started);
    return started;
  };

  return {
    async news(userId) {
      // 인증 전이거나 토큰이 막혔으면 아사나도 서버도 부르지 않는다.
      if ((await status(userId)) !== 'verified') return ok({ unseen: [] });
      const gids = await readGids(userId);
      if (!gids.ok) return gids;
      const news = await sync(gids.data);
      return news.ok ? ok({ unseen: news.data.unseen }) : news;
    },

    async seen(_userId, gid) {
      const result = await markSeen(gid);
      if (result.ok) onChanged();
      return result;
    },

    forget(userId) {
      remembered.delete(userId);
      reading.delete(userId);
    },
  };
}
