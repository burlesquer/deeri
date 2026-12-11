import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { browserCandidates, firstExisting } from '@deeri/welfare-collector';
import puppeteer, { type Browser } from 'puppeteer-core';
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

/** 로그인 창은 Chrome을 먼저 찾는다(메일플러그의 사람 확인이 가장 잘 통과한다). 없으면 Edge */
export function findMailplugBrowser(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): string | null {
  const candidates = browserCandidates(env, platform);
  // 실행 파일 이름만 본다: 사용자 폴더 이름에 같은 글자가 들어 있어도 순서가 바뀌지 않는다.
  const isChrome = (path: string): boolean => /chrom[^\\/]*$/i.test(path);
  const chromeFirst = [...candidates.filter(isChrome), ...candidates.filter((path) => !isChrome(path))];
  return firstExisting(chromeFirst, existsSync);
}

export const profileDir = (root: string, userId: string): string => join(root, `profile-${userFileKey(userId)}`);

/** 프로필로 보이지 않는 브라우저를 띄운다. 잠금이 풀리기를 몇 번 기다려 준다. 끝내 못 띄우면 null */
export async function launchHeadless(executablePath: string, userDataDir: string): Promise<Browser | null> {
  mkdirSync(userDataDir, { recursive: true });
  for (let attempt = 1; attempt <= LAUNCH_ATTEMPTS; attempt += 1) {
    try {
      return await puppeteer.launch({
        executablePath,
        userDataDir,
        headless: true,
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
 * 보통 브라우저 창을 로그인 화면으로 띄운다. 로그인을 마친 사용자가 창을 직접 닫으면 그때 로그인을 확인한다.
 * 이 창에는 디버깅 연결을 하나도 달지 않는다: `--remote-debugging-pipe`만 달아도 Chrome이 navigator.webdriver를 켜서
 * 로그인 화면의 사람 확인(Cloudflare)이 사람이 눌러도 실패한다. 그래서 로그인을 마쳤는지 지켜보다 닫아 주지도 못한다.
 * (주차의 아이파킹 로그인도 이 창을 쓴다)
 */
export function openLoginWindow(executablePath: string, userDataDir: string, url: string = MAILPLUG_ATTENDANCE_URL): LoginWindow {
  mkdirSync(userDataDir, { recursive: true });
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
  return { closed, cancel: () => endTree(child.pid, () => void child.kill()) };
}

/** 창을 닫는다. Windows에서는 딸린 프로세스까지 끝내야 프로필 잠금이 풀린다. */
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
