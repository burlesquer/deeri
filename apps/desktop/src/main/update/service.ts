import {
  manualDownloadUrl,
  releaseNotesText,
  updateModeFor,
  type AppUpdateState,
  type PastRelease,
} from '../../common/app-update';

/** electron-updater의 autoUpdater에서 쓰는 부분만 */
export interface UpdaterLike {
  autoDownload: boolean;
  autoInstallOnAppQuit: boolean;
  // 이벤트마다 인자가 달라 여기서는 좁히지 않는다(받는 쪽에서 모양을 정한다).
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  on(event: string, listener: (...args: any[]) => void): unknown;
  checkForUpdates(): Promise<unknown>;
  downloadUpdate(): Promise<unknown>;
  quitAndInstall(isSilent?: boolean, isForceRunAfter?: boolean): void;
}

/** 설치를 시작하고 이만큼 지나도 앱이 꺼지지 않으면 실패로 본다(다시 시도할 수 있게). */
export const INSTALL_TIMEOUT_MS = 60_000;

interface ReleaseInfo {
  version: string;
  releaseNotes?: unknown;
  files?: readonly { url: string }[];
}

export interface AppUpdateOptions {
  updater: UpdaterLike;
  platform: NodeJS.Platform;
  /** 설치본에서만 true. 개발 실행은 새 버전을 확인하지 않는다. */
  enabled: boolean;
  currentVersion: string;
  /** 지금 버전의 패치노트(설치본에 든 release-notes.md). 없으면 null */
  currentNotes?: string | null;
  /** 지난 버전들의 패치노트(설치본에 든 release-history.json에서 고른 것). 없으면 빈 목록 */
  history?: readonly PastRelease[];
  /** 릴리스 파일이 있는 주소. 직접 설치할 설치 파일의 주소를 만들 때 쓴다. */
  feedUrl: string;
  openExternal(url: string): Promise<void>;
  onChange(state: AppUpdateState): void;
  /** 새 버전을 처음 알았을 때 한 번(버전마다) */
  onAvailable(state: AppUpdateState): void;
  log(scope: string, error: unknown): void;
}

export interface AppUpdate {
  state(): AppUpdateState;
  /**
   * 새 버전이 있는지 확인한다. 결과는 onChange로 온다. 실패해도 던지지 않는다.
   * byUser: 사용자가 「다시 확인」을 눌렀다. 이때만 확인 중과 결과(최신, 실패)를 상태에 적는다.
   */
  check(byUser?: boolean): Promise<void>;
  /** 사용자가 "업데이트"를 눌렀다: 받아서 설치하거나(auto), 설치 파일 받기를 연다(manual). */
  start(): Promise<void>;
}

/**
 * 새 버전 확인과 설치. 사용자가 누르기 전에는 아무것도 받지 않는다.
 * Windows는 받은 뒤 조용히 설치하고 앱을 다시 켠다. 그 밖(서명 전의 macOS)은 앱이 자신을 바꿀 수 없어 설치 파일만 받아 준다.
 */
export function createAppUpdate(options: AppUpdateOptions): AppUpdate {
  const { updater, feedUrl, log } = options;
  updater.autoDownload = false;
  updater.autoInstallOnAppQuit = false;

  let current: AppUpdateState = {
    currentVersion: options.currentVersion,
    phase: 'none',
    version: null,
    notes: null,
    currentNotes: options.currentNotes ?? null,
    history: options.history ?? [],
    mode: updateModeFor(options.platform),
    percent: null,
    checkable: options.enabled,
    check: 'idle',
  };
  let files: readonly { url: string }[] = [];
  let announced: string | null = null;

  const set = (patch: Partial<AppUpdateState>): void => {
    current = { ...current, ...patch };
    options.onChange(current);
  };
  const busy = (): boolean => current.phase === 'downloading' || current.phase === 'installing';
  const checking = (): boolean => current.check === 'checking';

  updater.on('update-available', (info: ReleaseInfo) => {
    // 받는 중에 온 확인 결과로 진행 상태를 덮지 않는다.
    if (busy()) return;
    files = info.files ?? [];
    set({ phase: 'available', version: info.version, notes: releaseNotesText(info.releaseNotes), percent: null, check: 'idle' });
    if (announced === info.version) return;
    announced = info.version;
    options.onAvailable(current);
  });
  updater.on('update-not-available', () => {
    // 사용자가 눌러서 확인한 것이면 「최신 버전입니다」를 알려 준다.
    if (!busy()) set({ phase: 'none', version: null, notes: null, percent: null, check: checking() ? 'latest' : current.check });
  });
  updater.on('download-progress', (progress: { percent: number }) => {
    if (current.phase === 'downloading') set({ percent: Math.floor(progress.percent) });
  });
  updater.on('update-downloaded', () => {
    set({ phase: 'installing', percent: null });
    // 조용히 설치하고(isSilent), 끝나면 앱을 다시 켠다(isForceRunAfter).
    updater.quitAndInstall(true, true);
    // 보통은 여기서 앱이 꺼진다. 꺼지지 않았다면 '설치 중'에 갇히지 않게 실패로 돌린다.
    setTimeout(() => {
      if (current.phase === 'installing') set({ phase: 'failed' });
    }, INSTALL_TIMEOUT_MS).unref();
  });
  updater.on('error', (error: Error) => {
    log('update', error);
    // 확인하다 난 오류는 조용히 넘긴다(다음 확인 때 다시 본다). 받다가 난 오류만 화면에 알린다.
    if (current.phase === 'downloading') set({ phase: 'failed', percent: null });
  });

  return {
    state: () => current,
    async check(byUser = false) {
      if (!options.enabled || busy() || checking()) return;
      if (byUser) set({ check: 'checking' });
      try {
        await updater.checkForUpdates();
      } catch (error) {
        log('update-check', error);
      }
      // 결과 이벤트가 오지 않았으면(연결 오류 등) 확인하지 못한 것이다.
      if (checking()) set({ check: 'failed' });
    },
    async start() {
      if (current.phase !== 'available' && current.phase !== 'failed') return;
      if (current.mode === 'manual') {
        const url = manualDownloadUrl(feedUrl, files);
        if (!url) {
          set({ phase: 'failed' });
          return;
        }
        set({ phase: 'available' });
        await options.openExternal(url).catch((error: unknown) => {
          log('update-open', error);
          set({ phase: 'failed' });
        });
        return;
      }
      set({ phase: 'downloading', percent: 0 });
      try {
        await updater.downloadUpdate();
      } catch (error) {
        log('update-download', error);
        set({ phase: 'failed', percent: null });
      }
    },
  };
}
