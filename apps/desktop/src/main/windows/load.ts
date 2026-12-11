import { join } from 'node:path';
import { app, type BrowserWindow } from 'electron';
import { logError } from '../log';

export type RendererPage = 'pet' | 'panel';

export const PRELOAD_PATH = join(__dirname, '../preload/index.js');

/** 개발 중에는 electron-vite 개발 서버, 그 외에는 빌드된 파일을 연다. */
export function loadRenderer(window: BrowserWindow, page: RendererPage): void {
  const devServerUrl = app.isPackaged ? undefined : process.env['ELECTRON_RENDERER_URL'];
  const loading = devServerUrl
    ? window.loadURL(`${devServerUrl}/${page}/index.html`)
    : window.loadFile(join(__dirname, `../renderer/${page}/index.html`));
  loading.catch((error: unknown) => logError(`load-${page}`, error));
}
