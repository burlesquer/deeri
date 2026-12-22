import fs from 'node:fs';
import { join } from 'node:path';
import { clientOsOf, formatClientHeader, type UserDto } from '@deeri/shared';
import { app, autoUpdater as nativeUpdater, powerMonitor, safeStorage, shell } from 'electron';
import { autoUpdater } from 'electron-updater';
import { pastReleases, releaseNotesText, trayUpdateLabel, type PastRelease } from '../common/app-update';
import { IPC, type IpcChannel } from '../common/ipc';
import { noPayloadSchema } from '../common/payloads';
import { APP_NAME, APP_USER_MODEL_ID } from './app-identity';
import { createApiClient } from './api/client';
import { createEndpoints } from './api/endpoints';
import { createAsanaClient } from './asana/client';
import { createFakeAsanaClient, createFakeAsanaVault } from './asana/fake';
import { createAsanaNews } from './asana/news';
import { createAsanaService } from './asana/service';
import { createAsanaTokenVault } from './asana/token-vault';
import { createAutostart } from './autostart';
import { shouldWakeOnSecondInstance } from './autostart-rules';
import {
  API_URL_PROBLEM_MESSAGES,
  ASANA_DRIVER_PROBLEM_MESSAGES,
  resolveApiBaseUrl,
  resolveAsanaDriver,
  resolveUserDataDir,
  resolveWelfareDriver,
  USER_DATA_DIR_PROBLEM_MESSAGES,
  WELFARE_DRIVER_PROBLEM_MESSAGES,
} from './env';
import { registerAsanaIpc } from './ipc/asana';
import { registerMailplugIpc } from './ipc/mailplug';
import { registerAssetsIpc } from './ipc/assets';
import { registerWeeklyReportIpc } from './ipc/weekly-report';
import { createHolidayService } from './holidays/service';
import { createHolidayStore } from './holidays/store';
import { registerHolidaysIpc } from './ipc/holidays';
import { registerParkingIpc } from './ipc/parking';
import { createParkingService } from './parking/service';
import { createParkingSite } from './parking/site';
import { createParkingStore } from './parking/store';
import { registerTeamSpaceIpc } from './ipc/team-space';
import { registerSupportIpc } from './ipc/support';
import { registerAuthIpc } from './ipc/auth';
import { createIpcRouter } from './ipc/router';
import { registerMeIpc } from './ipc/me';
import { registerMenuPrefsIpc } from './ipc/menu-prefs';
import { registerTeamIpc } from './ipc/team';
import { registerWelfareIpc } from './ipc/welfare';
import { registerWindowIpc } from './ipc/window';
import { logError } from './log';
import { createMailplugService } from './mailplug/service';
import { createMailplugSite } from './mailplug/site';
import { createMailplugStore } from './mailplug/store';
import { createMenuPrefsStore } from './menu-prefs-store';
import { createSessionManager } from './session/manager';
import { createTokenStore } from './session/store';
import { createVerificationVault } from './session/verification-vault';
import { createTray, type AppTray } from './tray';
import { RELEASES_URL, UPDATE_CHECK_INTERVAL_MS } from './update/feed';
import { createAppUpdate } from './update/service';
import { createWelfareHub } from './welfare-hub';
import { createWelfareLocal, type WelfareLocal } from './welfare/local';
import { createPanelWindow, type PanelWindow } from './windows/panel';
import { createPetWindow, type PetWindow } from './windows/pet';
import { createPetPinStore } from './windows/pet-pin-store';
import { createPetZoomStore } from './windows/pet-zoom-store';
import { createPositionStore } from './windows/position-store';
import { installGlobalGuards } from './windows/security';
import { createSignalListener } from './signals/listener';
import { createAsanaAccountSync } from './asana/account-sync';
import { startMidnightTick } from './signals/midnight';
import type { PetSignal } from '../common/api';

const SESSION_FILE = 'session.bin';
const POSITION_FILE = 'pet-position.json';
const PET_ZOOM_FILE = 'pet-zoom.json';
const PET_PIN_FILE = 'pet-pin.json';
const SETTINGS_FILE = 'settings.json';
const MENU_PREFS_FILE = 'menu-prefs.json';
const HOLIDAYS_FILE = 'holidays.json';
const ASANA_DIR = 'asana';
const MAILPLUG_DIR = 'mailplug';
const PARKING_DIR = 'parking';
/** 끌 때 돌던 브라우저가 닫히기를 기다려 주는 시간 */
const QUIT_GRACE_MS = 5_000;

// 트레이는 참조가 사라지면 아이콘도 사라지므로 모듈 수준에서 붙잡아 둔다.
let tray: AppTray | null = null;

/** 펫 창과 (열려 있으면) 패널 창 모두에 알린다. */
function broadcast(pet: PetWindow, panel: PanelWindow, channel: IpcChannel, payload?: unknown): void {
  const targets = [pet.window, panel.current()];
  for (const target of targets) {
    if (target && !target.isDestroyed()) target.webContents.send(channel, payload);
  }
}

const broadcastSession = (pet: PetWindow, panel: PanelWindow, user: UserDto | null): void =>
  broadcast(pet, panel, IPC.sessionChanged, user);

/** 설치본에 함께 든 이번 버전의 패치노트. 앱 정보에서 "최신 버전입니다" 아래에 보여 준다. 읽지 못하면 없는 것으로 둔다. */
function readCurrentNotes(): string | null {
  try {
    return releaseNotesText(fs.readFileSync(join(app.getAppPath(), 'release-notes.md'), 'utf8'));
  } catch {
    return null;
  }
}

/** 설치본에 함께 든 지난 버전들의 패치노트. 앱 정보의 "지난 업데이트"에 보여 준다. 읽지 못하면 없는 것으로 둔다. */
function readHistory(): PastRelease[] {
  try {
    const raw: unknown = JSON.parse(fs.readFileSync(join(app.getAppPath(), 'release-history.json'), 'utf8'));
    return pastReleases(raw, app.getVersion());
  } catch {
    return [];
  }
}

function start(): void {
  installGlobalGuards();
  const userData = app.getPath('userData');

  const tokenStore = createTokenStore({ safeStorage, fs, filePath: join(userData, SESSION_FILE) });

  const { baseUrl, problem } = resolveApiBaseUrl(process.env['DEERI_API_URL'], {
    builtIn: import.meta.env.MAIN_VITE_DEERI_API_URL,
    isPackaged: app.isPackaged,
  });
  if (problem) logError('env', API_URL_PROBLEM_MESSAGES[problem]);

  const endpoints = createEndpoints(
    createApiClient({
      baseUrl,
      fetchFn: (input, init) => fetch(input, init),
      getToken: tokenStore.get,
      // 운영 화면의 버전 현황에 쓰인다. 개발 실행처럼 버전이 형식에 맞지 않으면 붙이지 않는다.
      clientHeader: formatClientHeader(app.getVersion(), clientOsOf(process.platform)),
    }),
  );

  // 켠 뒤 펫이 화면에 나오기까지 걸린 시간. DEERI_STARTUP_TIMING을 준 실행(릴리스 전 확인)에서만 한 번 적는다.
  let startupTimed = !process.env['DEERI_STARTUP_TIMING'];
  /** 켠 뒤 펫이 한 번이라도 나타났는지. 그 전에는 펫 창이 준비되면 스스로 나타난다. */
  let petLaunched = false;
  const pet = createPetWindow(
    createPositionStore(fs, join(userData, POSITION_FILE)),
    (visibility) => {
      tray?.update(visibility.phase);
      if (visibility.phase !== 'hidden') petLaunched = true;
      if (startupTimed || visibility.phase === 'hidden') return;
      startupTimed = true;
      process.stdout.write(`[startup] pet-shown ${Math.round(process.uptime() * 1000)}ms\n`);
    },
    createPetZoomStore(fs, join(userData, PET_ZOOM_FILE)),
    createPetPinStore(fs, join(userData, PET_PIN_FILE)),
  );
  // 패널이 닫히면 펫 창에 알려, 메뉴를 보던 자리로 다시 펼치게 한다.
  const panel = createPanelWindow(() => {
    if (!pet.window.isDestroyed()) pet.window.webContents.send(IPC.petPanelHidden);
  });
  /** 펫 창에만 보낸다: 메뉴의 요약을 다시 받을 뿐이라, 패널에서 쓰고 있던 화면은 건드리지 않는다. */
  const petSignal = (topic: PetSignal): void => {
    if (!pet.window.isDestroyed()) pet.window.webContents.send(IPC.petSignal, topic);
  };
  /** 아사나 신호를 받으면 방금 읽어 둔 회의 목록을 버리고 다시 읽게 한다. 뒤에서 채운다. */
  let forgetAsanaNews: (() => void) | null = null;
  /** 로그인하면 이 PC의 아사나 계정 번호를 서버에 올린다. 뒤에서 채운다. */
  let uploadAsanaAccount: ((userId: string) => void) | null = null;
  const signals = createSignalListener({
    baseUrl,
    fetchFn: (input, init) => fetch(input, init),
    getToken: tokenStore.get,
    clientHeader: formatClientHeader(app.getVersion(), clientOsOf(process.platform)),
    onSignal: (topic) => {
      if (topic === 'asana') forgetAsanaNews?.();
      petSignal(topic);
    },
    onReconnected: () => petSignal('all'),
  });
  // 오늘 처음 받은 내역의 느낌표는 날짜가 바뀌면 꺼진다: 서버가 알릴 일이 아니라 앱이 자정에 한 번 다시 받는다.
  startMidnightTick(() => petSignal('welfare'));
  const vault = createVerificationVault();
  // 세션과 서로를 참조하므로 세션을 만든 뒤에 채운다.
  let welfareLocal: WelfareLocal | null = null;
  const session = createSessionManager({
    endpoints,
    tokenStore,
    vault,
    onChange: (user) => {
      broadcastSession(pet, panel, user);
      // 로그인했거나 세션이 복원되면 밀린 수집을 하고, 팀을 나갔으면 저장한 우리카드 계정을 지운다.
      welfareLocal?.onSession(user);
      signals.setActive(user !== null);
      if (user) uploadAsanaAccount?.(user.id);
    },
  });

  const autostart = createAutostart({
    app,
    fs,
    settingsPath: join(userData, SETTINGS_FILE),
    platform: process.platform,
    execPath: process.execPath,
    argv: process.argv,
  });
  autostart.applyDefault();

  const router = createIpcRouter((senderId) =>
    [pet.window, panel.current()].some(
      (window) => window && !window.isDestroyed() && window.webContents.id === senderId,
    ),
  );
  const welfare = createWelfareHub({
    fetchOverview: () => session.guard(() => endpoints.welfareOverview()),
    broadcast: () => broadcast(pet, panel, IPC.welfareChanged),
  });
  const assets = { changed: () => broadcast(pet, panel, IPC.assetsChanged) };
  const weeklyReport = { changed: () => broadcast(pet, panel, IPC.weeklyReportChanged) };
  const teamSpace = { changed: () => broadcast(pet, panel, IPC.teamSpaceChanged) };
  const support = { os: clientOsOf(process.platform), changed: () => broadcast(pet, panel, IPC.supportChanged) };
  const welfareDriver = resolveWelfareDriver(process.env['DEERI_WELFARE_DRIVER'], app.isPackaged);
  if (welfareDriver.problem) logError('env', WELFARE_DRIVER_PROBLEM_MESSAGES[welfareDriver.problem]);
  const local = createWelfareLocal({
    userData,
    fs,
    safeStorage,
    driver: welfareDriver.driver,
    endpoints,
    getUser: session.getUser,
    guard: session.guard,
    onChanged: welfare.changed,
    autostarted: autostart.launchedAtLogin,
  });
  welfareLocal = local;
  local.start();
  powerMonitor.on('resume', local.resumed);
  powerMonitor.on('resume', signals.reconnect);

  const asanaDriver = resolveAsanaDriver(process.env['DEERI_ASANA_DRIVER'], app.isPackaged);
  if (asanaDriver.problem) logError('env', ASANA_DRIVER_PROBLEM_MESSAGES[asanaDriver.problem]);
  // 개발용 가짜 아사나는 아사나에도 디스크에도 닿지 않는다: 토큰 없이 회의실 화면을 볼 수 있다.
  const fakeAsana = asanaDriver.driver === 'fake';
  const asana = createAsanaService({
    client: fakeAsana ? createFakeAsanaClient() : createAsanaClient((input, init) => fetch(input, init)),
    vault: fakeAsana
      ? createFakeAsanaVault()
      : createAsanaTokenVault({ safeStorage, fs, dir: join(userData, ASANA_DIR) }),
    onChanged: () => broadcast(pet, panel, IPC.asanaChanged),
  });

  const mailplugDir = join(userData, MAILPLUG_DIR);
  const mailplug = createMailplugService({
    site: createMailplugSite({ profileRoot: mailplugDir }),
    store: createMailplugStore({ safeStorage, fs, dir: mailplugDir }),
    onChanged: () => broadcast(pet, panel, IPC.mailplugChanged),
  });

  const parkingDir = join(userData, PARKING_DIR);
  const parkingChanged = (): void => broadcast(pet, panel, IPC.parkingChanged);
  const parkingService = createParkingService({
    site: createParkingSite({ profileRoot: parkingDir }),
    store: createParkingStore({ safeStorage, fs, dir: parkingDir }),
    remote: {
      status: () => session.guard(() => endpoints.parkingStatus()),
      push: (snapshot) => session.guard(() => endpoints.parkingPushAccount(snapshot)),
      expire: () => session.guard(() => endpoints.parkingExpireAccount()),
      claim: (id) => session.guard(() => endpoints.parkingClaim({ id })),
      release: (id) => session.guard(() => endpoints.parkingRelease({ id })),
      revokeClaim: (id) => session.guard(() => endpoints.parkingRevokeClaim({ id })),
      revokeRelease: (id) => session.guard(() => endpoints.parkingRevokeRelease({ id })),
      revoke: (id) => session.guard(() => endpoints.parkingRevoke({ id })),
      approve: (id, appliedCarNumber) => session.guard(() => endpoints.parkingApprove({ id, appliedCarNumber })),
    },
    onChanged: parkingChanged,
  });
  const parking = { service: parkingService, changed: parkingChanged };

  // 릴리스 전 확인용: DEERI_UPDATE_SELFTEST를 주면 새 버전을 찾는 즉시 스스로 업데이트하고, 과정을 표준 출력에 적는다.
  // (scripts/update-selftest-mac.sh가 옛 버전 번호로 만든 앱을 띄워 실제 업데이트를 끝까지 시켜 본다.)
  const updateSelfTest = Boolean(process.env['DEERI_UPDATE_SELFTEST']);
  if (updateSelfTest) {
    const line = (level: string) => (message: unknown): void => {
      process.stdout.write(`[updater:${level}] ${message instanceof Error ? `${message.name}: ${message.message}` : String(message)}\n`);
    };
    autoUpdater.logger = { info: line('info'), warn: line('warn'), error: line('error'), debug: line('debug') };
  }
  const update = createAppUpdate({
    updater: autoUpdater,
    platform: process.platform,
    enabled: app.isPackaged,
    currentVersion: app.getVersion(),
    currentNotes: readCurrentNotes(),
    history: readHistory(),
    feedUrl: RELEASES_URL,
    openExternal: (url) => shell.openExternal(url),
    onChange: (state) => {
      broadcast(pet, panel, IPC.updateChanged, state);
      tray?.refresh();
      if (updateSelfTest) process.stdout.write(`[update-selftest] phase=${state.phase} version=${state.version ?? '-'}\n`);
    },
    // 새 버전을 처음 알았을 때 업데이트 화면을 띄운다. 그 뒤로는 트레이 메뉴에서 연다.
    // 패널을 쓰고 있는 중이면 끼어들지 않는다(쓰던 화면과 입력이 사라진다). 트레이 메뉴에는 표시된다.
    onAvailable: () => {
      if (updateSelfTest) {
        void update.start();
        return;
      }
      const open = panel.current();
      if (!open || open.isDestroyed() || !open.isVisible()) panel.open('update');
    },
    log: logError,
  });
  router.query(IPC.updateGet, () => update.state());
  router.on(IPC.updateCheck, noPayloadSchema, () => void update.check(true));
  router.on(IPC.updateStart, noPayloadSchema, () => void update.start());

  const menuPrefs = createMenuPrefsStore(fs, join(userData, MENU_PREFS_FILE));
  const holidays = createHolidayService({
    store: createHolidayStore(fs, join(userData, HOLIDAYS_FILE)),
    fetchYear: (year) => session.guard(() => endpoints.holidaysYear(year)),
    clock: Date.now,
    onChanged: (year) => broadcast(pet, panel, IPC.holidaysChanged, year),
    log: logError,
  });
  const asanaNews = createAsanaNews({
    status: async (userId) => (await asana.overview(userId)).status,
    mine: (userId) => asana.mine(userId),
    sync: (gids) => session.guard(() => endpoints.asanaMeetingsSync(gids)),
    markSeen: (gid) => session.guard(() => endpoints.asanaMeetingSeen(gid)),
    onChanged: () => broadcast(pet, panel, IPC.asanaChanged),
  });
  const asanaAccountSync = createAsanaAccountSync({
    userGid: (userId) => asana.userGid(userId),
    save: (gid) => session.guard(() => endpoints.asanaAccountSave(gid)),
    remove: () => session.guard(() => endpoints.asanaAccountRemove()),
    notify: (gids) => session.guard(() => endpoints.asanaMeetingsNotify(gids)),
    isCurrent: (userId) => session.getUser()?.id === userId,
  });
  uploadAsanaAccount = (userId) => void asanaAccountSync.upload(userId);
  // 세션이 이미 복원돼 있으면 지금 올린다. 이 버전으로 올라온 사람은 다시 인증하지 않아도 여기서 올라간다.
  const signedIn = session.getUser();
  if (signedIn) uploadAsanaAccount(signedIn.id);
  forgetAsanaNews = () => {
    const user = session.getUser();
    if (user) asanaNews.forget(user.id);
  };
  const ctx = { endpoints, session, vault, pet, panel, welfare, assets, weeklyReport, teamSpace, support, welfareLocal: local, asana, asanaNews, asanaAccountSync, mailplug, parking, menuPrefs, holidays };
  registerAuthIpc(router, ctx);
  registerTeamIpc(router, ctx);
  registerMeIpc(router, ctx);
  registerWelfareIpc(router, ctx);
  registerAssetsIpc(router, ctx);
  registerWeeklyReportIpc(router, ctx);
  registerTeamSpaceIpc(router, ctx);
  registerSupportIpc(router, ctx);
  registerAsanaIpc(router, ctx);
  registerMailplugIpc(router, ctx);
  registerParkingIpc(router, ctx);
  registerHolidaysIpc(router, ctx);
  registerWindowIpc(router, ctx);
  registerMenuPrefsIpc(router, {
    session,
    store: menuPrefs,
    changed: (prefs) => broadcast(pet, panel, IPC.menuPrefsChanged, prefs),
  });

  tray = createTray(
    {
      showPet: pet.requestShow,
      hidePet: pet.requestHide,
      quit: () => app.quit(),
      autostart: autostart.available ? autostart : null,
      update: { label: () => trayUpdateLabel(update.state()), open: () => panel.open('update') },
    },
    pet.visibility().phase,
  );

  // 앱을 다시 실행하면(바탕화면 아이콘 등) 숨어 있던 펫이 깨어난다.
  // 컴퓨터를 켤 때의 자동 실행이 겹친 것이면 조용히 둔다.
  app.on('second-instance', (_event, argv) => {
    if (shouldWakeOnSecondInstance(argv)) pet.requestShow();
  });
  // macOS: Dock 아이콘을 누르거나 켜져 있는 앱을 다시 열면 second-instance가 아니라 이 신호가 온다.
  // 메뉴 막대 아이콘이 노치 뒤로 밀려 보이지 않아도 숨은 펫을 깨울 수 있어야 한다.
  // 앱을 켜는 순간에도 올 수 있다: 그때는 펫 창이 그려진 뒤 스스로 나타나도록 두어, 나타나는 움직임을 건너뛰지 않게 한다.
  app.on('activate', () => {
    if (petLaunched) pet.requestShow();
  });
  let collectorClosed = false;
  // 업데이트 설치는 설치 프로그램이 이미 돌면서 앱이 꺼지기를 기다린다. 종료를 미루지 않고, 브라우저만 닫으라고 시켜 둔다.
  // (electron-updater가 quitAndInstall에서 Electron의 autoUpdater로 이 이벤트를 낸다.)
  // macOS에서는 이때 Electron이 창을 모두 닫은 뒤에야 앱을 끈다(before-quit은 그다음에 온다).
  // 창이 닫히기를 막아 둔 채면 앱이 꺼지지 않아 업데이트가 설치되지 않으므로, 여기서 먼저 풀어 준다.
  nativeUpdater.on('before-quit-for-update', () => {
    pet.allowClose();
    panel.allowClose();
    collectorClosed = true;
    void local.dispose();
    void mailplug.dispose();
    void parkingService.dispose();
  });
  app.on('before-quit', (event) => {
    pet.allowClose();
    panel.allowClose();
    tray?.destroy();
    tray = null;
    if (collectorClosed) return;
    // 수집하던 브라우저가 남지 않도록 닫은 뒤에 끝낸다. 닫히지 않아도 오래 기다리지는 않는다.
    collectorClosed = true;
    event.preventDefault();
    const grace = new Promise<void>((resolve) => setTimeout(resolve, QUIT_GRACE_MS));
    void Promise.race([Promise.all([local.dispose(), mailplug.dispose(), parkingService.dispose()]), grace]).finally(() => app.quit());
  });

  // 켤 때 한 번, 그 뒤로는 켜 둔 채 쓰는 사람도 알 수 있게 주기적으로 새 버전을 확인한다.
  void update.check();
  setInterval(() => void update.check(), UPDATE_CHECK_INTERVAL_MS).unref();

  // 서버가 꺼져 있어도 앱은 로그아웃 상태의 펫으로 뜬다.
  tokenStore
    .load()
    .then(() => session.restore())
    .catch((error: unknown) => logError('session-restore', error));
}

/**
 * 개발용 실행(목 서버 등)은 DEERI_USER_DATA_DIR로 세션, 우리카드 계정 보관함, 창 위치를 평소 프로필과 따로 쓴다.
 * 단일 실행 잠금도 userData 폴더 기준이므로, 잠금을 청하기 전이자 userData를 처음 읽기 전에 정한다.
 * 계속 실행해도 되면 true. 값이 잘못됐거나 폴더를 쓸 수 없으면 평소 프로필로 돌아가지 않고 멈춘다.
 */
function applyUserDataDir(): boolean {
  const { dir, problem } = resolveUserDataDir(process.env['DEERI_USER_DATA_DIR'], app.isPackaged);
  if (problem) logError('env', USER_DATA_DIR_PROBLEM_MESSAGES[problem]);
  if (problem === 'invalid') return false;
  if (!dir) return true;
  try {
    fs.mkdirSync(dir, { recursive: true });
    app.setPath('userData', dir);
    return true;
  } catch (error) {
    logError('env', `DEERI_USER_DATA_DIR 폴더를 쓸 수 없습니다 (${error instanceof Error ? error.name : 'error'}). 실행을 멈춥니다.`);
    return false;
  }
}

app.setName(APP_NAME);
// 작업 표시줄이 electron.exe가 아니라 우리 앱으로 묶이고, 창 아이콘을 따르게 한다.
if (process.platform === 'win32') app.setAppUserModelId(APP_USER_MODEL_ID);

if (!applyUserDataDir()) {
  app.exit(1);
} else if (app.requestSingleInstanceLock()) {
  // 트레이 앱이므로 창이 모두 숨겨져도 종료하지 않는다.
  app.on('window-all-closed', () => undefined);
  app
    .whenReady()
    .then(start)
    .catch((error: unknown) => {
      logError('startup', error);
      app.exit(1);
    });
} else {
  app.quit();
}
