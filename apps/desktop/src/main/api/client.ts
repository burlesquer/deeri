import { CHARACTER_SET, CHARACTER_SET_HEADER, CLIENT_HEADER, ERROR_CODES } from '@deeri/shared';
import { z } from 'zod';
import { fail, networkFailure, ok, type Result } from '../../common/result';
import { logError } from '../log';

const REQUEST_TIMEOUT_MS = 10_000;
const LOGIN_REQUIRED_MESSAGE = '로그인이 필요합니다.';

const envelopeSchema = z.discriminatedUnion('success', [
  z.object({ success: z.literal(true), data: z.unknown() }),
  z.object({
    success: z.literal(false),
    error: z.object({ code: z.enum(ERROR_CODES), message: z.string().min(1) }),
  }),
]);

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

export interface ApiClientOptions {
  /** null이면 주소가 안전하지 않다는 뜻이다. 어떤 요청도 보내지 않고 연결 실패로 답한다. */
  baseUrl: string | null;
  fetchFn: FetchLike;
  /** 세션 토큰. 메인 프로세스 밖으로 나가지 않는다. */
  getToken: () => string | null;
  /** 요청마다 붙이는 X-Deeri-Client 값(앱 버전; OS). null이면 붙이지 않는다. 운영 화면의 버전 현황에 쓰인다. */
  clientHeader?: string | null;
  timeoutMs?: number;
}

export interface ApiRequest<T> {
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  path: string;
  /** 응답 data의 모양. 서버 응답도 외부 입력이므로 검증한다. */
  schema: z.ZodType<T, z.ZodTypeDef, unknown>;
  body?: unknown;
  query?: Readonly<Record<string, string>>;
  auth?: boolean;
  /** 큰 응답(캡처 이미지, 장부)처럼 오래 걸릴 수 있는 요청만 따로 정한다. */
  timeoutMs?: number;
}

export interface ApiClient {
  request<T>(req: ApiRequest<T>): Promise<Result<T>>;
}

function buildUrl(baseUrl: string, path: string, query?: Readonly<Record<string, string>>): string {
  const search = query ? `?${new URLSearchParams(query).toString()}` : '';
  return `${baseUrl}${path}${search}`;
}

function buildInit(
  req: ApiRequest<unknown>,
  token: string | null,
  timeoutMs: number,
  clientHeader: string | null,
): RequestInit {
  // 이 앱이 아는 캐릭터 부품 판. 서버는 이보다 새 부품을 0번으로 내려서 답한다.
  const headers: Record<string, string> = { accept: 'application/json', [CHARACTER_SET_HEADER]: String(CHARACTER_SET) };
  if (clientHeader) headers[CLIENT_HEADER] = clientHeader;
  if (req.body !== undefined) headers['content-type'] = 'application/json';
  if (token) headers.authorization = `Bearer ${token}`;
  return {
    method: req.method,
    headers,
    body: req.body === undefined ? undefined : JSON.stringify(req.body),
    signal: AbortSignal.timeout(req.timeoutMs ?? timeoutMs),
  };
}

function parseEnvelope<T>(payload: unknown, schema: z.ZodType<T, z.ZodTypeDef, unknown>): Result<T> {
  const envelope = envelopeSchema.safeParse(payload);
  if (!envelope.success) return networkFailure();
  if (!envelope.data.success) return fail(envelope.data.error.code, envelope.data.error.message);
  const data = schema.safeParse(envelope.data.data);
  return data.success ? ok(data.data) : networkFailure();
}

export function createApiClient(options: ApiClientOptions): ApiClient {
  const timeoutMs = options.timeoutMs ?? REQUEST_TIMEOUT_MS;

  const { baseUrl } = options;

  async function request<T>(req: ApiRequest<T>): Promise<Result<T>> {
    if (baseUrl === null) return networkFailure();
    const token = req.auth ? options.getToken() : null;
    if (req.auth && !token) return fail('UNAUTHORIZED', LOGIN_REQUIRED_MESSAGE);
    try {
      const response = await options.fetchFn(
        buildUrl(baseUrl,req.path, req.query),
        buildInit(req, token, timeoutMs, options.clientHeader ?? null),
      );
      return parseEnvelope(await response.json(), req.schema);
    } catch (error) {
      // 연결 실패, 시간 초과, JSON이 아닌 응답은 모두 같은 안내로 묶는다. (로그에는 경로와 원인만 남긴다.)
      logError(`api ${req.method} ${req.path}`, error);
      return networkFailure();
    }
  }

  return { request };
}
