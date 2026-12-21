import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { findBrowser } from '@deeri/welfare-collector';
import type { Browser } from 'puppeteer-core';
import { MAILPLUG_ATTENDANCE_URL } from '../../common/mailplug';
import { logError } from '../log';
import { userFileKey } from '../welfare/credential-vault';
import { sleep } from './dom';
import type { LoginWindow } from './site-types';

/**
 * 메일플러그 전용 브라우저. 사용자마다 프로필 폴더가 하나 있고, 로그인(쿠키와 키)은 그 안에만 있다.
 * 세션이 그 프로필의 키에 묶여 있어 다른 곳으로 옮길 수 없으므로, 로그인하는 창과 자동화가 같은 프로필을 쓴다.
 * 프로필은 한 번에 한 프로세스만 쓸 수 있다.
 */
const SCOPE = 'mailplug-browser';
const VIEWPORT = { width: 1440, height: 900 } as const;
const COMMON_ARGS = ['--no-first-run', '--no-default-browser-check'] as const;
/** 창이 닫힌 직후에는 프로필 잠금이 늦게 풀린다(길면 15초쯤). */
const LAUNCH_ATTEMPTS = 8;
const LAUNCH_RETRY_MS = 3_000;
const REMOVE_ATTEMPTS = 6;
/**
 * puppeteer가 기본으로 붙이는 인자 가운데 빼는 것. 이 둘이 붙으면 보이지 않는 브라우저가 쿠키를 푸는 열쇠를
 * 운영체제의 보관함(macOS 키체인)이 아니라 가짜 보관함에서 찾는다. 로그인 창은 보통 Chrome이라 진짜 보관함의 열쇠로
 * 쿠키를 잠그므로, 같은 프로필을 열어도 로그인 쿠키를 읽지 못해 로그인이 안 된 것으로 보인다(macOS에서 그랬다).
 */
const MOCK_KEY_STORE_ARGS = ['--use-mock-keychain', '--password-store=basic'];
/**
 * 로그인 창을 정상 종료로 닫기 시작한 뒤에 쓴 프로필이라는 표시. macOS에서 이 표시가 없는 프로필은 예전 방식(SIGTERM)으로
 * 닫힌 적이 있어 localStorage 파일이 깨져 있을 수 있다: 깨진 뒤로는 새로 로그인해도 Chrome이 읽지 못한다.
 */
const CLEAN_QUIT_MARK = 'deeri-clean-quit';

/**
 * 로그인 창을 띄우기 전에 프로필 폴더를 마련한다. macOS에서 표시가 없는 예전 프로필은 한 번 지우고 새로 만든다
 * (로그인 창에서 곧 다시 로그인하므로 잃는 것은 그 프로필에 남아 있던 로그인뿐이다). 지우지 못하면 있는 프로필을 그대로 쓴다.
 */
export function prepareLoginProfile(userDataDir: string, platform: NodeJS.Platform = process.platform): void {
  const mark = join(userDataDir, CLEAN_QUIT_MARK);
  if (platform === 'darwin' && existsSync(userDataDir) && !existsSync(mark)) {
    try {
      rmSync(userDataDir, { recursive: true, force: true });
    } catch (error) {
      logError(SCOPE, error instanceof Error ? error.name : 'reset failed');
      return;
    }
  }
  mkdirSync(userDataDir, { recursive: true });
  if (platform === 'darwin' && !existsSync(mark)) writeFileSync(mark, '');
}

/**
 * 「로그인 완료」를 누른 뒤 브라우저를 닫기까지 두는 시간. 메일플러그는 로그인 뒤 화면이 뜨고 나서도 한동안
 * 로그인 정보를 저장한다: 2초 만에 닫으면 「로그인 상태 유지」를 눌렀어도 로그인이 남지 않았고, 10초를 두면 남았다.
 */
export const LOGIN_SETTLE_MS = 10_000;
/** 정상 종료를 부탁하고 이만큼 지나도 살아 있으면 프로세스를 끝낸다. */
export const QUIT_LIMIT_MS = 15_000;

/** 메일플러그·주차가 쓰는 브라우저: 이 PC에 설치된 Chrome. 없으면 null */
export function findMailplugBrowser(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): string | null {
  return findBrowser(env, platform);
}

export const profileDir = (root: string, userId: string): string => join(root, `profile-${userFileKey(userId)}`);

/** 프로필로 보이지 않는 브라우저를 띄운다. 잠금이 풀리기를 몇 번 기다려 준다. 끝내 못 띄우면 null */
export async function launchHeadless(executablePath: string, userDataDir: string): Promise<Browser | null> {
  mkdirSync(userDataDir, { recursive: true });
  for (let attempt = 1; attempt <= LAUNCH_ATTEMPTS; attempt += 1) {
    try {
      // puppeteer-core는 브라우저를 띄울 때에야 읽는다: 앱을 켤 때 읽으면 쓰지 않는 사람도 그만큼 늦게 켜지고 메모리를 더 쓴다.
      const { launch } = await import('puppeteer-core');
      return await launch({
        executablePath,
        userDataDir,
        headless: true,
        ignoreDefaultArgs: MOCK_KEY_STORE_ARGS,
        // 디버깅 포트를 열지 않고 파이프로만 붙는다: 이 PC의 다른 프로세스가 로그인된 브라우저에 붙지 못한다.
        pipe: true,
        defaultViewport: VIEWPORT,
        args: [...COMMON_ARGS, '--lang=ko-KR', '--disk-cache-size=1', '--media-cache-size=1'],
      });
    } catch (error) {
      logError(SCOPE, error instanceof Error ? error.name : 'launch failed');
      if (attempt < LAUNCH_ATTEMPTS) await sleep(LAUNCH_RETRY_MS);
    }
  }
  return null;
}

/**
 * 보통 브라우저 창을 로그인 화면으로 띄운다. 로그인을 마친 사용자가 Deeri에서 「로그인 완료」를 누르면 finish가
 * 브라우저를 정상 종료하고, 브라우저가 끝나면 로그인을 확인한다. 창을 닫는 것으로는 알 수 없다: macOS에서는 창을 닫아도
 * 브라우저가 끝나지 않는다. (사용자가 브라우저를 직접 끝낸 경우에도 closed는 풀린다.)
 * 이 창에는 디버깅 연결을 하나도 달지 않는다: `--remote-debugging-pipe`만 달아도 Chrome이 navigator.webdriver를 켜서
 * 로그인 화면의 사람 확인(Cloudflare)이 사람이 눌러도 실패한다. 그래서 로그인을 마쳤는지 지켜보다 닫아 주지도 못한다.
 * 닫는 것도 브라우저 안이 아니라 밖에서 한다(운영체제에 종료를 부탁한다): 사이트가 보기에는 사용자가 끈 것과 같다.
 * (주차의 아이파킹 로그인도 이 창을 쓴다)
 */
export function openLoginWindow(executablePath: string, userDataDir: string, url: string = MAILPLUG_ATTENDANCE_URL): LoginWindow {
  prepareLoginProfile(userDataDir);
  // 열 주소는 여기 적힌 하나뿐이다. 로그인 주소가 아니라 근태 화면을 연다: 로그인이 안 돼 있으면 메일플러그가 로그인 화면으로 보내고,
  // 이미 돼 있으면 근태 화면이 바로 뜬다. (로그인된 채 로그인 주소를 열면 로그인 화면에 머문다.)
  // 창을 닫으면 프로세스도 끝나야 한다: 뒤에 남으면 창이 닫힌 것을 알 수 없고 프로필도 잠긴 채다.
  const args = [`--user-data-dir=${userDataDir}`, ...COMMON_ARGS, '--disable-background-mode', url];
  const child = spawn(executablePath, args, { stdio: 'ignore' });
  const closed = new Promise<void>((resolve) => {
    child.once('exit', () => resolve());
    child.once('error', (error) => {
      logError(SCOPE, error.name);
      resolve();
    });
  });
  let exited = false;
  void closed.then(() => {
    exited = true;
  });
  const cancel = (): void => endTree(child.pid, () => void child.kill());
  let finishing = false;
  const finish = (): void => {
    if (finishing || exited) return;
    finishing = true;
    const quit = setTimeout(() => {
      if (exited) return;
      quitGently(child.pid, () => void child.kill());
      const force = setTimeout(() => !exited && cancel(), QUIT_LIMIT_MS);
      void closed.then(() => clearTimeout(force));
    }, LOGIN_SETTLE_MS);
    void closed.then(() => clearTimeout(quit));
  };
  return { closed, cancel, finish };
}

/**
 * 브라우저에 정상 종료를 부탁한다: 로그인 정보를 디스크에 쓰고 끝나게 한다(강제로 끝내면 쓰기 전에 꺼질 수 있다).
 * Windows는 창에 닫기를 보낸다(taskkill, /F 없이). macOS는 앱 종료를 부탁한다(메뉴의 「종료」와 같다): SIGTERM을 보내면
 * Chrome이 수십 ms 만에 꺼지면서 쓰던 것을 마치지 못해, 쿠키가 남지 않거나 localStorage 파일이 깨졌다.
 * 그 밖에서는 SIGTERM을 보낸다.
 */
function quitGently(pid: number | undefined, fallback: () => void): void {
  if (pid === undefined) return fallback();
  if (process.platform === 'win32') {
    const closer = spawn('taskkill', ['/PID', String(pid)], { stdio: 'ignore', windowsHide: true });
    closer.once('error', fallback);
    return;
  }
  if (process.platform !== 'darwin') return fallback();
  // 같은 Chrome이 사용자의 평소 창으로도 떠 있을 수 있어, 앱 이름이 아니라 이 프로세스 번호로 부탁한다.
  const asker = spawn('osascript', ['-l', 'JavaScript', '-e', MAC_QUIT_SCRIPT, String(pid)], { stdio: 'ignore' });
  asker.once('error', fallback);
  asker.once('exit', (code) => code !== 0 && fallback());
}

/** 프로세스 번호로 앱을 찾아 종료를 부탁한다. 못 찾았거나 부탁하지 못했으면 실패로 끝난다. */
const MAC_QUIT_SCRIPT = `
ObjC.import('AppKit');
function run(argv) {
  const app = $.NSRunningApplication.runningApplicationWithProcessIdentifier(Number(argv[0]));
  if (app.isNil() || !app.terminate) throw new Error('not asked');
}`;

/** 브라우저를 바로 끝낸다. Windows에서는 딸린 프로세스까지 끝내야 프로필 잠금이 풀린다. */
function endTree(pid: number | undefined, fallback: () => void): void {
  if (process.platform !== 'win32' || pid === undefined) return fallback();
  const killer = spawn('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
  killer.once('error', fallback);
}

/** 프로필 폴더를 지운다. 브라우저가 막 닫혀 파일이 잠겨 있으면 몇 번 다시 해 본다. 끝내 못 지우면 false */
export async function removeProfile(userDataDir: string): Promise<boolean> {
  for (let attempt = 1; attempt <= REMOVE_ATTEMPTS; attempt += 1) {
    try {
      rmSync(userDataDir, { recursive: true, force: true });
      return true;
    } catch (error) {
      if (attempt === REMOVE_ATTEMPTS) logError(SCOPE, error instanceof Error ? error.name : 'remove failed');
      else await sleep(LAUNCH_RETRY_MS);
    }
  }
  return false;
}
