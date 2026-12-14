import { isAbsolute, normalize } from 'node:path';

export const DEFAULT_API_URL = 'http://127.0.0.1:8787';

/** 평문 http를 허용하는 호스트. URL.hostname은 IPv6를 대괄호째로 돌려준다. */
const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(['127.0.0.1', '[::1]', 'localhost']);

export type ApiUrlProblem = 'invalid' | 'insecure' | 'refused';

export interface ApiUrlResolution {
  /** null이면 API 호출을 아예 보내지 않는다. */
  baseUrl: string | null;
  problem: ApiUrlProblem | null;
}

export interface ApiUrlOptions {
  /** 빌드할 때 앱 안에 넣은 서버 주소(MAIN_VITE_DEERI_API_URL). 설치본은 이 주소로만 붙는다. */
  builtIn?: string | undefined;
  isPackaged?: boolean;
}

type ParsedApiUrl = { ok: true; baseUrl: string; isLoopback: boolean } | { ok: false; problem: 'invalid' | 'insecure' };

/**
 * - https는 어떤 호스트든 허용한다.
 * - http는 이 컴퓨터(루프백)일 때만 허용한다. 그 밖의 http 주소로는 비밀번호와 토큰이 평문으로 나간다.
 */
function parseApiUrl(raw: string): ParsedApiUrl {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, problem: 'invalid' };
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return { ok: false, problem: 'invalid' };
  const isLoopback = LOOPBACK_HOSTS.has(url.hostname);
  if (url.protocol === 'http:' && !isLoopback) return { ok: false, problem: 'insecure' };
  return { ok: true, baseUrl: url.origin + url.pathname.replace(/\/+$/, ''), isLoopback };
}

/**
 * 서버 주소를 정한다. 앱 안에 넣은 주소(builtIn)가 기본이고, 없으면 이 컴퓨터의 개발 서버다.
 * 개발용 실행은 DEERI_API_URL(raw)로 다른 서버를 가리킬 수 있다.
 * - 설치본에서는 DEERI_API_URL을 쓰지 않는다(환경 변수 하나로 로그인 정보가 다른 서버로 가지 않게).
 * - 이 컴퓨터가 아닌 http 주소면 호출을 모두 막는다.
 * - URL이 아니거나 http(s)가 아니면 기본 주소로 돌아간다.
 */
export function resolveApiBaseUrl(raw: string | undefined, options: ApiUrlOptions = {}): ApiUrlResolution {
  const builtIn = options.builtIn?.trim() ? parseApiUrl(options.builtIn.trim()) : null;
  if (builtIn && !builtIn.ok && builtIn.problem === 'insecure') return { baseUrl: null, problem: 'insecure' };
  const fallback = builtIn?.ok ? builtIn.baseUrl : DEFAULT_API_URL;
  const fallbackProblem = builtIn && !builtIn.ok ? builtIn.problem : null;

  if (!raw) return { baseUrl: fallback, problem: fallbackProblem };
  if (options.isPackaged) return { baseUrl: fallback, problem: 'refused' };
  const parsed = parseApiUrl(raw);
  if (parsed.ok) return { baseUrl: parsed.baseUrl, problem: null };
  return parsed.problem === 'insecure'
    ? { baseUrl: null, problem: 'insecure' }
    : { baseUrl: fallback, problem: 'invalid' };
}

export const API_URL_PROBLEM_MESSAGES: Readonly<Record<ApiUrlProblem, string>> = {
  invalid: '서버 주소(DEERI_API_URL)가 http(s) 주소가 아니어서 기본 주소를 사용합니다.',
  insecure:
    '서버 주소(DEERI_API_URL)가 이 컴퓨터가 아닌 http 주소입니다. 비밀번호와 토큰이 평문으로 전송되지 않도록 서버 호출을 모두 막습니다. https 주소를 사용하세요.',
  refused: '설치본에서는 DEERI_API_URL을 쓸 수 없습니다. 앱에 들어 있는 서버 주소를 사용합니다.',
};

/**
 * 설치본을 만들 때 넣을 서버 주소(MAIN_VITE_DEERI_API_URL)를 확인한다. 문제가 없으면 null, 있으면 빌드를 멈출 이유.
 * 설치본은 다른 사람의 PC에서 돌므로 주소가 꼭 있어야 하고, https여야 하며, 빌드한 컴퓨터 자신을 가리키면 안 된다.
 */
export function checkReleaseApiUrl(raw: string | undefined): string | null {
  const value = raw?.trim() ?? '';
  if (!value) {
    return 'MAIN_VITE_DEERI_API_URL이 없습니다. apps/desktop/.env.release 에 설치본이 붙을 서버의 https 주소를 적어 주세요.';
  }
  const parsed = parseApiUrl(value);
  if (!parsed.ok || !value.toLowerCase().startsWith('https://')) {
    if (parsed.ok && parsed.isLoopback) {
      return 'MAIN_VITE_DEERI_API_URL이 이 컴퓨터를 가리킵니다. 설치본이 붙을 서버의 https 주소를 적어 주세요.';
    }
    return 'MAIN_VITE_DEERI_API_URL은 https 주소여야 합니다.';
  }
  if (parsed.isLoopback || new URL(value).hostname === '0.0.0.0') {
    return 'MAIN_VITE_DEERI_API_URL이 이 컴퓨터를 가리킵니다. 설치본이 붙을 서버의 https 주소를 적어 주세요.';
  }
  return null;
}

export type WelfareDriver = 'wooricard' | 'fake';
export type WelfareDriverProblem = 'invalid' | 'refused';

export interface WelfareDriverResolution {
  driver: WelfareDriver;
  problem: WelfareDriverProblem | null;
}

/**
 * DEERI_WELFARE_DRIVER를 읽는다. 'fake'는 브라우저도 우리카드도 쓰지 않는 개발용 수집기다.
 * 배포본에서는 어떤 값이 와도 진짜 수집기만 쓴다(가짜 내역이 서버에 올라가지 않게).
 */
export function resolveWelfareDriver(raw: string | undefined, isPackaged: boolean): WelfareDriverResolution {
  if (!raw || raw === 'wooricard') return { driver: 'wooricard', problem: null };
  if (raw !== 'fake') return { driver: 'wooricard', problem: 'invalid' };
  return isPackaged ? { driver: 'wooricard', problem: 'refused' } : { driver: 'fake', problem: null };
}

export const WELFARE_DRIVER_PROBLEM_MESSAGES: Readonly<Record<WelfareDriverProblem, string>> = {
  invalid: "DEERI_WELFARE_DRIVER는 'wooricard' 또는 'fake'여야 합니다. 기본 수집기를 사용합니다.",
  refused: '배포본에서는 DEERI_WELFARE_DRIVER=fake를 쓸 수 없습니다. 기본 수집기를 사용합니다.',
};

export type AsanaDriver = 'asana' | 'fake';
export type AsanaDriverProblem = 'invalid' | 'refused';

export interface AsanaDriverResolution {
  driver: AsanaDriver;
  problem: AsanaDriverProblem | null;
}

/**
 * DEERI_ASANA_DRIVER를 읽는다. 'fake'는 아사나에 닿지 않고 회의실과 예약을 메모리에만 두는 개발용 아사나다(main/asana/fake.ts).
 * 배포본에서는 어떤 값이 와도 진짜 아사나만 쓴다(만든 예약이 어디에도 남지 않는데 예약된 것처럼 보이지 않게).
 */
export function resolveAsanaDriver(raw: string | undefined, isPackaged: boolean): AsanaDriverResolution {
  if (!raw || raw === 'asana') return { driver: 'asana', problem: null };
  if (raw !== 'fake') return { driver: 'asana', problem: 'invalid' };
  return isPackaged ? { driver: 'asana', problem: 'refused' } : { driver: 'fake', problem: null };
}

export const ASANA_DRIVER_PROBLEM_MESSAGES: Readonly<Record<AsanaDriverProblem, string>> = {
  invalid: "DEERI_ASANA_DRIVER는 'asana' 또는 'fake'여야 합니다. 진짜 아사나를 사용합니다.",
  refused: '배포본에서는 DEERI_ASANA_DRIVER=fake를 쓸 수 없습니다. 진짜 아사나를 사용합니다.',
};

export type UserDataDirProblem = 'invalid' | 'refused';

export interface UserDataDirResolution {
  /** null이면 Electron의 기본 userData 폴더를 그대로 쓴다. */
  dir: string | null;
  problem: UserDataDirProblem | null;
}

/**
 * DEERI_USER_DATA_DIR을 읽는다. 개발용 실행(목 서버 등)이 세션, 우리카드 계정 보관함, 창 위치를
 * 평소 프로필과 섞지 않도록 userData 폴더를 따로 쓰게 한다. 절대 경로만 받는다(상대 경로는 실행 위치에 따라 달라진다).
 * 배포본에서는 어떤 값이 와도 기본 폴더만 쓴다. 개발용 실행에서 값이 잘못됐으면(invalid) 기본 폴더로 돌아가지 말고
 * 실행을 멈춰야 한다: 따로 쓰려던 실행이 평소 프로필에 섞이면 안 된다.
 */
export function resolveUserDataDir(raw: string | undefined, isPackaged: boolean): UserDataDirResolution {
  const value = raw?.trim() ?? '';
  if (!value) return { dir: null, problem: null };
  if (isPackaged) return { dir: null, problem: 'refused' };
  if (value.includes('\0') || !isAbsolute(value)) return { dir: null, problem: 'invalid' };
  return { dir: normalize(value), problem: null };
}

export const USER_DATA_DIR_PROBLEM_MESSAGES: Readonly<Record<UserDataDirProblem, string>> = {
  invalid: 'DEERI_USER_DATA_DIR은 절대 경로여야 합니다. 평소 프로필을 건드리지 않도록 실행을 멈춥니다.',
  refused: '배포본에서는 DEERI_USER_DATA_DIR을 쓸 수 없습니다. 기본 폴더를 사용합니다.',
};
