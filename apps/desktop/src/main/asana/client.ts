import { fail, ok, type Result } from '../../common/result';
import { logError } from '../log';

const BASE_URL = 'https://app.asana.com/api/1.0';
const TIMEOUT_MS = 15_000;
const PAGE_LIMIT = 100;
/** 목록을 끝없이 따라가지 않는다: 100개씩 최대 20쪽 */
const MAX_PAGES = 20;

export const ASANA_TOKEN_INVALID_MESSAGE = '아사나 토큰이 유효하지 않습니다.';
export const ASANA_FORBIDDEN_MESSAGE = '아사나에서 이 작업을 할 권한이 없습니다.';
export const ASANA_UNAVAILABLE_MESSAGE = '아사나가 요청을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.';
export const ASANA_NETWORK_MESSAGE = '아사나에 연결할 수 없습니다. 잠시 후 다시 시도해 주세요.';

export type AsanaMethod = 'GET' | 'POST' | 'PUT' | 'DELETE';

export interface AsanaRequest {
  token: string;
  method: AsanaMethod;
  /** '/users/me'처럼 /로 시작하는 경로 */
  path: string;
  query?: Readonly<Record<string, string>>;
  /** 아사나가 받는 봉투의 data에 들어갈 값 */
  body?: unknown;
}

export interface AsanaClient {
  /** 응답 봉투의 data를 그대로 돌려준다. 모양은 부르는 쪽이 확인한다. */
  request(input: AsanaRequest): Promise<Result<unknown>>;
  /** 여러 쪽에 걸친 목록을 끝까지 모은다. */
  list(input: Omit<AsanaRequest, 'method' | 'body'>): Promise<Result<readonly unknown[]>>;
}

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

function statusFailure(status: number): Result<never> {
  if (status === 401) return fail('ASANA_TOKEN_INVALID', ASANA_TOKEN_INVALID_MESSAGE);
  if (status === 403 || status === 404) return fail('ASANA_FORBIDDEN', ASANA_FORBIDDEN_MESSAGE);
  return fail('ASANA_UNAVAILABLE', ASANA_UNAVAILABLE_MESSAGE);
}

const REASON_MAX = 300;

/** 실패한 응답에서 아사나가 적어 준 이유만 뽑는다. 읽을 수 없으면 빈 문자열 */
async function reasonOf(response: { json(): Promise<unknown> }): Promise<string> {
  try {
    const body: unknown = await response.json();
    const errors = isRecord(body) && Array.isArray(body['errors']) ? body['errors'] : [];
    return errors
      .map((entry: unknown) => (isRecord(entry) && typeof entry['message'] === 'string' ? entry['message'] : ''))
      .filter(Boolean)
      .join(' / ')
      .slice(0, REASON_MAX);
  } catch {
    return '';
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

/**
 * 아사나 REST API. 토큰은 Authorization 머리말로만 나가고, 기록하지 않는다.
 * 실패는 모두 결과 봉투로 돌려준다: 토큰이 막혔는지(401)만 따로 구분해 두면 계정 화면이 재인증을 안내할 수 있다.
 */
export function createAsanaClient(fetchFn: FetchLike): AsanaClient {
  const send = async (input: AsanaRequest): Promise<Result<Record<string, unknown>>> => {
    const url = new URL(`${BASE_URL}${input.path}`);
    for (const [key, value] of Object.entries(input.query ?? {})) url.searchParams.set(key, value);
    try {
      const response = await fetchFn(url.toString(), {
        method: input.method,
        headers: {
          Authorization: `Bearer ${input.token}`,
          Accept: 'application/json',
          ...(input.body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        body: input.body === undefined ? undefined : JSON.stringify({ data: input.body }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!response.ok) {
        // 아사나가 적어 준 이유(errors[].message)까지 남긴다. 혹시 토큰이 되돌아와도 기록에는 남기지 않는다.
        const reason = (await reasonOf(response)).split(input.token).join('[토큰]');
        logError('asana', `${input.method} ${input.path} → ${response.status} ${reason}`.trim());
        return statusFailure(response.status);
      }
      const parsed: unknown = await response.json();
      return isRecord(parsed) ? ok(parsed) : fail('ASANA_UNAVAILABLE', ASANA_UNAVAILABLE_MESSAGE);
    } catch (error) {
      logError('asana', error instanceof Error ? error.name : 'request failed');
      return fail('NETWORK', ASANA_NETWORK_MESSAGE);
    }
  };

  return {
    async request(input) {
      const result = await send(input);
      return result.ok ? ok(result.data['data']) : result;
    },
    async list(input) {
      const items: unknown[] = [];
      let offset: string | null = null;
      for (let page = 0; page < MAX_PAGES; page += 1) {
        const query = { ...input.query, limit: String(PAGE_LIMIT), ...(offset ? { offset } : {}) };
        const result = await send({ ...input, method: 'GET', query });
        if (!result.ok) return result;
        const data = result.data['data'];
        if (!Array.isArray(data)) return fail('ASANA_UNAVAILABLE', ASANA_UNAVAILABLE_MESSAGE);
        items.push(...(data as unknown[]));
        const next = result.data['next_page'];
        offset = isRecord(next) && typeof next['offset'] === 'string' ? next['offset'] : null;
        if (!offset) return ok(items);
      }
      // 끝까지 받지 못한 목록으로 겹침을 판단하면 안 된다: 잘린 목록은 실패로 돌려준다.
      logError('asana', `GET ${input.path} → 목록이 너무 깁니다`);
      return fail('ASANA_UNAVAILABLE', ASANA_UNAVAILABLE_MESSAGE);
    },
  };
}
