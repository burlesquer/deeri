import { existsSync } from 'node:fs';
import path from 'node:path';

/**
 * 이 PC에 이미 설치된 Chromium 계열 브라우저(Edge, Chrome)를 찾는다.
 * 수집기는 브라우저를 내려받지 않고 사용자의 PC에 있는 것을 쓴다.
 * 드라이브 문자는 적어 두지 않고 환경변수(ProgramFiles 등)로 경로를 만든다.
 */

type Env = Readonly<Record<string, string | undefined>>;

const WIN_BASE_VARS: readonly string[] = ['ProgramFiles', 'ProgramFiles(x86)', 'LOCALAPPDATA'];
const WIN_EDGE: readonly string[] = ['Microsoft', 'Edge', 'Application', 'msedge.exe'];
const WIN_CHROME: readonly string[] = ['Google', 'Chrome', 'Application', 'chrome.exe'];

const MAC_EDGE = 'Microsoft Edge.app/Contents/MacOS/Microsoft Edge';
const MAC_CHROME = 'Google Chrome.app/Contents/MacOS/Google Chrome';

const LINUX_CANDIDATES: readonly string[] = [
  '/usr/bin/microsoft-edge',
  '/usr/bin/microsoft-edge-stable',
  '/opt/microsoft/msedge/msedge',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/opt/google/chrome/chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/snap/bin/chromium',
];

/** Windows의 환경변수 이름은 대소문자를 가리지 않는다. 넘겨받은 객체가 평범한 객체여도 찾을 수 있게 한다. */
function envValue(env: Env, name: string): string | null {
  const wanted = name.toLowerCase();
  const key = Object.keys(env).find((candidate) => candidate.toLowerCase() === wanted);
  const value = key === undefined ? undefined : env[key];
  return value !== undefined && value.trim() !== '' ? value : null;
}

function windowsCandidates(env: Env): string[] {
  const bases = WIN_BASE_VARS.map((name) => envValue(env, name)).filter((base): base is string => base !== null);
  const under = (parts: readonly string[]): string[] => bases.map((base) => path.win32.join(base, ...parts));
  return [...under(WIN_EDGE), ...under(WIN_CHROME)];
}

function macCandidates(env: Env): string[] {
  const home = envValue(env, 'HOME');
  const roots = ['/Applications', ...(home === null ? [] : [path.posix.join(home, 'Applications')])];
  const under = (app: string): string[] => roots.map((root) => path.posix.join(root, app));
  return [...under(MAC_EDGE), ...under(MAC_CHROME)];
}

/**
 * 플랫폼별로 브라우저가 있을 만한 경로를 우선순위대로 돌려준다(Edge 먼저, 그다음 Chrome).
 * 파일이 실제로 있는지는 보지 않는다.
 */
export function browserCandidates(env: Env, platform: NodeJS.Platform): string[] {
  if (platform === 'win32') return [...new Set(windowsCandidates(env))];
  if (platform === 'darwin') return macCandidates(env);
  if (platform === 'linux') return [...LINUX_CANDIDATES];
  return [];
}

/** 후보 가운데 실제로 있는 첫 번째 경로. 없으면 null. */
export function firstExisting(candidates: readonly string[], exists: (file: string) => boolean): string | null {
  return candidates.find((candidate) => exists(candidate)) ?? null;
}

/** 이 PC에서 쓸 브라우저 실행 파일. 못 찾으면 null(→ BROWSER_NOT_FOUND). */
export function findBrowser(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): string | null {
  return firstExisting(browserCandidates(env, platform), existsSync);
}

/**
 * 작업에 쓸 브라우저를 정한다. 경로를 직접 지정했으면 그것만 본다
 * (지정한 파일이 없다고 다른 브라우저로 넘어가지 않는다).
 */
export function resolveBrowser(
  override: string | undefined,
  find: () => string | null = findBrowser,
  exists: (file: string) => boolean = existsSync,
): string | null {
  if (override !== undefined && override.trim() !== '') return exists(override) ? override : null;
  return find();
}
