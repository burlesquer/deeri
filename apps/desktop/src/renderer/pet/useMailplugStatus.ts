import type { UserDto } from '@deeri/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { MailplugStatus } from '../../common/mailplug';

export interface MailplugStatusState {
  /** 이 PC의 메일플러그 계정 상태. 로그아웃했거나 아직 받지 못했으면 null */
  status: MailplugStatus | null;
  /** 메뉴를 열 때와 하위 메뉴로 들어갈 때 부른다. */
  refresh: () => void;
}

/** 펫 메뉴의 메일플러그 느낌표와 잠금에 쓰는 상태. 메뉴를 열 때와 방송(mailplug:changed)을 받을 때만 다시 받는다. */
export function useMailplugStatus(user: UserDto | null): MailplugStatusState {
  const [status, setStatus] = useState<MailplugStatus | null>(null);
  const scope = user?.id ?? null;
  const latestScope = useRef(scope);
  latestScope.current = scope;

  const refresh = useCallback((): void => {
    const asked = latestScope.current;
    if (!asked) return;
    window.deeri.mailplug
      .overview()
      .then((result) => {
        // 기다리는 사이 계정이 바뀌었으면 버린다. 실패했으면 잠가 두는 쪽이 안전하다.
        if (latestScope.current === asked) setStatus(result.ok ? result.data.status : null);
      })
      .catch(() => {
        if (latestScope.current === asked) setStatus(null);
      });
  }, []);

  // 계정이 바뀌면 남의 상태를 들고 있지 않는다.
  useEffect(() => {
    setStatus(null);
    if (scope) refresh();
  }, [scope, refresh]);

  useEffect(() => window.deeri.mailplug.onChanged(refresh), [refresh]);

  return { status: scope ? status : null, refresh };
}
