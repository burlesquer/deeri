import { z } from 'zod';
import {
  autostartSupported,
  isAutostartLaunch,
  isAutostartOn,
  loginItemRequest,
  loginItemTarget,
  shouldApplyAutostartDefault,
  type LoginItemRequest,
  type LoginItemState,
} from './autostart-rules';
import { logError } from './log';

/** Electron app 중 여기서 쓰는 부분 */
export interface AutostartApp {
  isPackaged: boolean;
  getLoginItemSettings(options?: Pick<LoginItemRequest, 'path' | 'args'>): LoginItemState;
  setLoginItemSettings(settings: LoginItemRequest): void;
}

/** node:fs 중 여기서 쓰는 부분 */
export interface SettingsFileSystem {
  existsSync(path: string): boolean;
  readFileSync(path: string, encoding: 'utf8'): string;
  writeFileSync(path: string, data: string, encoding: 'utf8'): void;
}

export interface AutostartOptions {
  app: AutostartApp;
  fs: SettingsFileSystem;
  /** userData 아래의 작은 설정 파일. 기본값을 이미 적용했는지만 기억한다. */
  settingsPath: string;
  platform: NodeJS.Platform;
  execPath: string;
  argv: readonly string[];
}

export interface Autostart {
  /** 트레이 메뉴에 항목을 보일지. 설치본의 Windows/macOS에서만 true */
  readonly available: boolean;
  /** 이번 실행이 컴퓨터를 켤 때의 자동 실행인지 */
  readonly launchedAtLogin: boolean;
  /** OS의 실제 상태를 지금 읽는다. */
  isEnabled(): boolean;
  setEnabled(enabled: boolean): void;
  /** 설치본의 첫 실행에서 한 번만 켠다. */
  applyDefault(): void;
}

const settingsSchema = z.object({ autostartDefaultApplied: z.boolean() });

/** 컴퓨터를 켤 때 자동 실행. 개발 중의 electron.exe는 등록하지 않는다(설치본에서만 동작한다). */
export function createAutostart({ app, fs, settingsPath, platform, execPath, argv }: AutostartOptions): Autostart {
  const available = app.isPackaged && autostartSupported(platform);
  const target = loginItemTarget(platform, execPath);

  const readState = (): LoginItemState | null => {
    if (!available) return null;
    try {
      return app.getLoginItemSettings(target);
    } catch (error) {
      logError('autostart', error);
      return null;
    }
  };

  const setEnabled = (enabled: boolean): void => {
    const request = available ? loginItemRequest(platform, execPath, enabled) : null;
    if (!request) return;
    try {
      app.setLoginItemSettings(request);
    } catch (error) {
      logError('autostart', error);
    }
  };

  const defaultApplied = (): boolean => {
    try {
      if (!fs.existsSync(settingsPath)) return false;
      const parsed = settingsSchema.safeParse(JSON.parse(fs.readFileSync(settingsPath, 'utf8')));
      return parsed.success && parsed.data.autostartDefaultApplied;
    } catch (error) {
      logError('autostart', error);
      return false;
    }
  };

  return {
    available,
    launchedAtLogin: isAutostartLaunch(argv, readState()),
    isEnabled() {
      const state = readState();
      return state !== null && isAutostartOn(platform, state);
    },
    setEnabled,
    applyDefault() {
      if (!shouldApplyAutostartDefault({ isPackaged: app.isPackaged, platform, defaultApplied: defaultApplied() })) return;
      try {
        // 먼저 기억한다: 기억하지 못했다면 켜지 않는다(끈 사람을 다음 실행에서 다시 켜는 일이 없게).
        fs.writeFileSync(settingsPath, JSON.stringify({ autostartDefaultApplied: true }), 'utf8');
      } catch (error) {
        logError('autostart', error);
        return;
      }
      setEnabled(true);
    },
  };
}
