import type { UserDto } from '@deeri/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { AsanaStatus } from '../../common/asana';

export interface AsanaStatusState {
  /** 이 PC의 아사나 계정 상태. 로그아웃했거나 아직 받지 못했으면 null */
  status: AsanaStatus | null;
  /** 새로 참석하게 된 회의의 수. 인증 전이거나 받지 못했으면 0 */
  newMeetings: number;
  /** 메뉴를 열 때와 하위 메뉴로 들어갈 때 부른다. */
  refresh: () => void;
}

/**
 * 펫 메뉴의 아사나 느낌표와 잠금에 쓰는 상태. 메뉴를 열 때와 방송(asana:changed)을 받을 때만 다시 받는다.
 * 계정 상태는 이 PC만 보고, 인증돼 있으면 새로 참석하게 된 회의가 있는지도 묻는다(아사나와 Deeri 서버).
 */
export function useAsanaStatus(user: UserDto | null): AsanaStatusState {
  const [status, setStatus] = useState<AsanaStatus | null>(null);
  const [newMeetings, setNewMeetings] = useState(0);
  const scope = user?.id ?? null;
  const latestScope = useRef(scope);
  latestScope.current = scope;
  /** 늦게 온 옛 답이 새 답을 덮지 않게 한다. */
  const latestAsk = useRef(0);

  /** 새로 참석하게 된 회의. 받지 못해도 계정 상태(잠금)는 건드리지 않고 느낌표만 지운다: 다음에 받을 때 다시 붙는다. */
  const askNews = useCallback((current: () => boolean): void => {
    window.deeri.asana
      .news()
      .then((news) => {
        if (current()) setNewMeetings(news.ok ? news.data.unseen.length : 0);
      })
      .catch(() => {
        if (current()) setNewMeetings(0);
      });
  }, []);

  const refresh = useCallback((): void => {
    const asked = latestScope.current;
    if (!asked) return;
    latestAsk.current += 1;
    const ask = latestAsk.current;
    const current = (): boolean => latestScope.current === asked && latestAsk.current === ask;
    window.deeri.asana
      .overview()
      .then((result) => {
        // 기다리는 사이 계정이 바뀌었으면 버린다. 실패했으면 잠가 두는 쪽이 안전하다.
        if (!current()) return;
        const next = result.ok ? result.data.status : null;
        setStatus(next);
        if (next !== 'verified') setNewMeetings(0);
        if (next === 'verified') askNews(current);
      })
      .catch(() => {
        if (!current()) return;
        setStatus(null);
        setNewMeetings(0);
      });
  }, [askNews]);

  // 계정이 바뀌면 남의 상태를 들고 있지 않는다.
  useEffect(() => {
    setStatus(null);
    setNewMeetings(0);
    if (scope) refresh();
  }, [scope, refresh]);

  useEffect(() => window.deeri.asana.onChanged(refresh), [refresh]);

  return { status: scope ? status : null, newMeetings: scope ? newMeetings : 0, refresh };
}
