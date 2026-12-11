import { app, session, type WebPreferences } from 'electron';
import { DEV_FLAG } from '../../common/ipc';

/** 모든 창이 공유하는 webPreferences. 렌더러는 Node와 완전히 분리된다. */
export function secureWebPreferences(preloadPath: string): WebPreferences {
  return {
    preload: preloadPath,
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true,
    webSecurity: true,
    webviewTag: false,
    devTools: !app.isPackaged,
    spellcheck: false,
    additionalArguments: app.isPackaged ? [] : [DEV_FLAG],
  };
}

/** 앱 화면은 번들된 페이지뿐이다. 이동, 새 창, 웹뷰, 권한 요청을 전부 막는다. */
export function installGlobalGuards(): void {
  app.on('web-contents-created', (_event, contents) => {
    contents.on('will-navigate', (event) => event.preventDefault());
    contents.on('will-redirect', (event) => event.preventDefault());
    contents.on('will-attach-webview', (event) => event.preventDefault());
    contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  });
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) =>
    callback(false),
  );
  // 요청뿐 아니라 "이미 허용됐는지" 묻는 확인에도 항상 아니라고 답한다.
  session.defaultSession.setPermissionCheckHandler(() => false);
}
