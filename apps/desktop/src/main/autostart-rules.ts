/** 컴퓨터를 켤 때 자동 실행: 무엇을 등록하고 언제 조용히 뜰지. (순수 규칙) Electron 호출은 autostart.ts가 한다. */

/** 자동 실행으로 뜬 것임을 알리는 표시. 이 인자가 있으면 펫을 깨우지 않고 첫 수집을 조금 미룬다. */
export const AUTOSTART_ARG = '--autostart';

/** Electron app.setLoginItemSettings에 넘기는 값 중 여기서 쓰는 부분 */
export interface LoginItemRequest {
  openAtLogin: boolean;
  /** (Windows) 작업 관리자의 시작 앱 사용 여부. 켤 때 함께 켠다. */
  enabled?: boolean;
  path?: string;
  args?: string[];
}

/** Electron app.getLoginItemSettings가 돌려주는 값 중 여기서 쓰는 부분 */
export interface LoginItemState {
  openAtLogin: boolean;
  /** (Windows) 등록돼 있고 작업 관리자에서 꺼 두지도 않았다 */
  executableWillLaunchAtLogin?: boolean;
  /** (macOS) 로그인 항목으로 열렸다 */
  wasOpenedAtLogin?: boolean;
}

/** Windows와 macOS에서만 지원한다. Linux에서는 아무것도 하지 않고 메뉴에도 보이지 않는다. */
export const autostartSupported = (platform: NodeJS.Platform): boolean => platform === 'win32' || platform === 'darwin';

/** 등록/조회할 때 같은 실행 파일과 인자를 가리켜야 한다(Windows는 이 둘로 항목을 찾는다). */
export function loginItemTarget(platform: NodeJS.Platform, execPath: string): Pick<LoginItemRequest, 'path' | 'args'> {
  return platform === 'win32' ? { path: execPath, args: [AUTOSTART_ARG] } : {};
}

/** 자동 실행을 켜거나 끌 때 OS에 넘길 값. 지원하지 않는 플랫폼이면 null */
export function loginItemRequest(platform: NodeJS.Platform, execPath: string, enabled: boolean): LoginItemRequest | null {
  if (!autostartSupported(platform)) return null;
  const target = loginItemTarget(platform, execPath);
  if (platform === 'win32') return { openAtLogin: enabled, ...(enabled ? { enabled: true } : {}), ...target };
  return { openAtLogin: enabled, ...target };
}

/** OS가 실제로 이 앱을 자동 실행할 상태인지. Windows에서는 작업 관리자에서 끈 것도 꺼짐으로 본다. */
export function isAutostartOn(platform: NodeJS.Platform, state: LoginItemState): boolean {
  if (!autostartSupported(platform)) return false;
  if (platform === 'win32') return state.openAtLogin && (state.executableWillLaunchAtLogin ?? true);
  return state.openAtLogin;
}

export interface AutostartDefaultInput {
  isPackaged: boolean;
  platform: NodeJS.Platform;
  /** 기본값(켜짐)을 이미 한 번 적용했는지. 설정 파일에 기억한다. */
  defaultApplied: boolean;
}

/**
 * 기본값(켜짐)을 지금 적용할지: 설치본의 첫 실행에서 딱 한 번만.
 * 개발 중의 electron.exe는 절대 등록하지 않고, 사용자가 끈 뒤에는 업데이트나 재시작으로 다시 켜지 않는다.
 */
export const shouldApplyAutostartDefault = ({ isPackaged, platform, defaultApplied }: AutostartDefaultInput): boolean =>
  isPackaged && autostartSupported(platform) && !defaultApplied;

/** 이번 실행이 컴퓨터를 켤 때의 자동 실행인지 */
export function isAutostartLaunch(argv: readonly string[], state: Pick<LoginItemState, 'wasOpenedAtLogin'> | null): boolean {
  return argv.includes(AUTOSTART_ARG) || state?.wasOpenedAtLogin === true;
}

/** 이미 떠 있는데 또 실행됐을 때 펫을 깨울지: 사용자가 직접 연 것이면 깨우고, 자동 실행이면 조용히 둔다. */
export const shouldWakeOnSecondInstance = (argv: readonly string[]): boolean => !argv.includes(AUTOSTART_ARG);
