import { IPC } from '../../common/ipc';
import {
  DEFAULT_MENU_PREFS,
  MENU_PREFS_SAVE_FAILED_MESSAGE,
  menuPrefsSchema,
  type MenuPrefs,
} from '../../common/menu-prefs';
import { fail, ok } from '../../common/result';
import type { MenuPrefsStore } from '../menu-prefs-store';
import type { SessionManager } from '../session/manager';
import type { IpcRouter } from './router';

const SESSION_REQUIRED_MESSAGE = '로그인이 필요합니다.';

export interface MenuPrefsIpcDeps {
  session: Pick<SessionManager, 'getUser'>;
  store: MenuPrefsStore;
  /** 두 창에 바뀐 설정을 알린다(menu-prefs:changed). */
  changed(prefs: MenuPrefs): void;
}

/** 처음 메뉴 개인화(숨김, 순서). 로그인한 계정의 것만 읽고 쓰며, 이 PC 밖으로 나가지 않는다. */
export function registerMenuPrefsIpc(router: IpcRouter, deps: MenuPrefsIpcDeps): void {
  const { session, store, changed } = deps;

  router.query(IPC.menuPrefsGet, () => {
    const user = session.getUser();
    return user ? store.load(user.id) : DEFAULT_MENU_PREFS;
  });

  router.handle(IPC.menuPrefsSet, menuPrefsSchema, (input) => {
    const user = session.getUser();
    if (!user) return fail('UNAUTHORIZED', SESSION_REQUIRED_MESSAGE);
    if (!store.save(user.id, input)) return fail('INTERNAL', MENU_PREFS_SAVE_FAILED_MESSAGE);
    changed(input);
    return ok<MenuPrefs>(input);
  });
}
