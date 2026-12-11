import type { UserDto, WelfareOverviewDto } from '@deeri/shared';
import type { Result } from '../common/result';

export interface WelfareHubOptions {
  fetchOverview: () => Promise<Result<WelfareOverviewDto>>;
  /** 두 창에 welfare:changed를 알린다. */
  broadcast: () => void;
}

/**
 * 복후비 요약(overview)의 마지막 값을 기억해, 패널을 열 때마다 서버를 기다리지 않게 한다.
 * 화면에서 상태가 바뀌었다고 알리면 기억을 지우고 두 창에 다시 받으라고 알린다.
 */
export interface WelfareHub {
  /** 방금 받은 요약을 기억한다. */
  remember(user: UserDto, overview: WelfareOverviewDto): void;
  /** 이 사용자의 요약. 기억해 둔 것이 없으면 서버에 묻고, 닿지 못하면 null. 팀이 없으면 묻지 않는다. */
  overviewFor(user: UserDto): Promise<WelfareOverviewDto | null>;
  /** 복후비 상태가 바뀌었다. */
  changed(): void;
}

/** 사용자나 소속 팀이 바뀌면 예전 요약을 쓰지 않는다. */
const ownerKey = (user: UserDto): string => `${user.id}:${user.team?.id ?? ''}`;

export function createWelfareHub(options: WelfareHubOptions): WelfareHub {
  let cached: { key: string; overview: WelfareOverviewDto } | null = null;

  const remember = (user: UserDto, overview: WelfareOverviewDto): void => {
    cached = { key: ownerKey(user), overview };
  };

  return {
    remember,
    async overviewFor(user) {
      if (!user.team) return null;
      if (cached?.key === ownerKey(user)) return cached.overview;
      const result = await options.fetchOverview();
      if (!result.ok) return null;
      remember(user, result.data);
      return result.data;
    },
    changed() {
      cached = null;
      options.broadcast();
    },
  };
}
