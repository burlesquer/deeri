import type { UserDto } from '@deeri/shared';
import { useEffect, useState } from 'react';

export interface SessionState {
  user: UserDto | null;
  /** 메인 프로세스에서 첫 상태를 받아 왔는지 */
  loaded: boolean;
}

const INITIAL: SessionState = { user: null, loaded: false };

/** 세션은 메인 프로세스가 갖고 있고, 창들은 session:changed 방송을 받아 따라간다. */
export function useSession(): SessionState {
  const [state, setState] = useState<SessionState>(INITIAL);

  useEffect(() => {
    let active = true;
    const apply = (user: UserDto | null): void => {
      if (active) setState({ user, loaded: true });
    };
    const unsubscribe = window.deeri.session.onChanged(apply);
    window.deeri.session.get().then(apply, () => apply(null));
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  return state;
}
