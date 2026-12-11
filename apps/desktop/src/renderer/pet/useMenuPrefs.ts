import type { UserDto } from '@deeri/shared';
import { useEffect, useState } from 'react';
import type { MenuPrefs } from '../../common/menu-prefs';

interface Loaded {
  /** 누구의 설정인지 (계정 id) */
  scope: string;
  prefs: MenuPrefs;
}

/**
 * 처음 메뉴 개인화(숨김, 순서). 계정이 바뀔 때 다시 받고, 내 정보의 메뉴 탭에서 바꾸면 방송(menu-prefs:changed)으로 따라간다.
 * 아직 못 받았거나 로그아웃했으면 null: 메뉴는 기본 순서로 모두 보인다.
 */
export function useMenuPrefs(user: UserDto | null): MenuPrefs | null {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const scope = user?.id ?? null;

  useEffect(() => {
    if (!scope) return undefined;
    let active = true;
    const apply = (prefs: MenuPrefs): void => {
      if (active) setLoaded({ scope, prefs });
    };
    const unsubscribe = window.deeri.menu.onPrefsChanged(apply);
    window.deeri.menu.prefs().then(apply, () => undefined);
    return () => {
      active = false;
      unsubscribe();
    };
  }, [scope]);

  // 계정이 바뀐 직후에도 앞 사람의 설정을 한 번도 그리지 않는다.
  return loaded && loaded.scope === scope ? loaded.prefs : null;
}
