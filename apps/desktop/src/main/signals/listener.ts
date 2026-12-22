import { CLIENT_HEADER, signalSchema, type SignalTopic } from '@deeri/shared';

/** 끊긴 뒤 다시 붙기까지: 2초에서 시작해 실패할 때마다 두 배, 1분까지. 붙으면 처음으로 돌아간다. */
export const RETRY_FIRST_MS = 2_000;
export const RETRY_MAX_MS = 60_000;
/** 서버가 이 주소를 모른다(옛 서버): 곧 나아지지 않으므로 드물게 다시 본다. */
export const RETRY_REFUSED_MS = 10 * 60_000;
const UNAUTHORIZED = 401;
/** 이 주소가 없다는 답. 그 밖의 실패(배포 중의 502, 너무 잦다는 429)는 평소처럼 간격을 늘려 다시 붙는다. */
const UNKNOWN_ROUTE = [404, 405];

export interface SignalListenerOptions {
  /** null이면 주소가 안전하지 않다는 뜻이다: 붙지 않는다. */
  baseUrl: string | null;
  fetchFn: (input: string, init: RequestInit) => Promise<Response>;
  getToken: () => string | null;
  clientHeader?: string | null;
  onSignal: (topic: SignalTopic) => void;
  /** 연결이 (다시) 붙었다. 끊겨 있던 사이의 신호는 놓쳤으므로 전부 다시 받게 한다. 처음 붙을 때는 부르지 않는다. */
  onReconnected: () => void;
  setTimer?: (run: () => void, ms: number) => unknown;
  clearTimer?: (timer: unknown) => void;
}

export interface SignalListener {
  /** 로그인했으면 붙고, 로그아웃했으면 끊는다. 같은 상태로 다시 불러도 된다. 로그인한 채 계정이 바뀌었으면 새 계정으로 다시 붙는다. */
  setActive(active: boolean): void;
  /** 잠에서 깼다: 죽은 연결을 기다리지 않고 지금 다시 붙는다. */
  reconnect(): void;
}

/** 받은 글에서 완성된 줄을 떼어 낸다. 남은 조각은 다음 글 앞에 붙인다. (순수 계산) */
export function splitLines(buffer: string): { lines: string[]; rest: string } {
  const parts = buffer.split(/\r?\n/);
  const rest = parts.pop() ?? '';
  return { lines: parts, rest };
}

/** `data: {"topic":"…"}` 한 줄에서 주제를 읽는다. 주석 줄, 모르는 주제, 깨진 줄은 null. (순수 계산) */
export function topicOf(line: string): SignalTopic | null {
  if (!line.startsWith('data:')) return null;
  try {
    const parsed = signalSchema.safeParse(JSON.parse(line.slice('data:'.length)));
    return parsed.success ? parsed.data.topic : null;
  } catch {
    return null;
  }
}

/**
 * 서버의 신호 연결(GET /signals)을 열어 두는 쪽. 메인 프로세스에만 있다: 토큰이 밖으로 나가지 않는다.
 * 신호는 "다시 받아라"일 뿐이라 놓쳐도 틀린 것이 남지 않는다(메뉴를 펼칠 때 전부 다시 받는다).
 */
export function createSignalListener(options: SignalListenerOptions): SignalListener {
  const setTimer = options.setTimer ?? ((run, ms) => setTimeout(run, ms));
  const clearTimer = options.clearTimer ?? ((timer) => clearTimeout(timer as NodeJS.Timeout));
  let active = false;
  /** 지금 열린(여는 중인) 연결. 새로 열면 바뀐다: 옛 연결의 뒷일이 새 연결을 건드리지 않게 한다. */
  let current: AbortController | null = null;
  /** 지금 연결을 연 토큰. 계정이 바뀌었는지 알아보는 데만 쓴다. */
  let connectedToken: string | null = null;
  let retryTimer: unknown = null;
  let retryMs = RETRY_FIRST_MS;
  let everConnected = false;

  const cancelRetry = (): void => {
    if (retryTimer !== null) clearTimer(retryTimer);
    retryTimer = null;
  };

  const retryLater = (ms: number): void => {
    cancelRetry();
    retryTimer = setTimer(() => {
      retryTimer = null;
      void connect();
    }, ms);
  };

  const read = async (response: Response, isCurrent: () => boolean): Promise<void> => {
    const reader = response.body?.getReader();
    if (!reader) return;
    const decoder = new TextDecoder();
    let buffer = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done || !isCurrent()) return;
      const { lines, rest } = splitLines(buffer + decoder.decode(value, { stream: true }));
      buffer = rest;
      for (const line of lines) {
        const topic = topicOf(line);
        if (topic) options.onSignal(topic);
      }
    }
  };

  async function connect(): Promise<void> {
    const token = options.getToken();
    if (!active || !options.baseUrl || !token) return;
    current?.abort();
    const controller = new AbortController();
    current = controller;
    connectedToken = token;
    const isCurrent = (): boolean => current === controller && active;
    let wait = retryMs;
    try {
      const headers: Record<string, string> = { accept: 'text/event-stream', authorization: `Bearer ${token}` };
      if (options.clientHeader) headers[CLIENT_HEADER] = options.clientHeader;
      const response = await options.fetchFn(`${options.baseUrl}/signals`, { method: 'GET', headers, signal: controller.signal });
      if (!isCurrent()) return;
      if (response.status === UNAUTHORIZED) {
        // 로그인이 풀렸다. 다시 로그인하면 setActive가 다시 붙인다.
        current = null;
        return;
      }
      if (response.ok) {
        retryMs = RETRY_FIRST_MS;
        wait = RETRY_FIRST_MS;
        if (everConnected) options.onReconnected();
        everConnected = true;
        await read(response, isCurrent);
      } else if (UNKNOWN_ROUTE.includes(response.status)) {
        wait = RETRY_REFUSED_MS;
      }
    } catch {
      // 서버에 닿지 못했거나 연결이 끊겼다: 아래에서 다시 붙는다.
    }
    if (!isCurrent()) return;
    current = null;
    retryMs = Math.min(retryMs * 2, RETRY_MAX_MS);
    retryLater(wait);
  }

  const stop = (): void => {
    cancelRetry();
    current?.abort();
    current = null;
    connectedToken = null;
  };

  return {
    setActive(next) {
      if (next === active) {
        // 로그아웃을 거치지 않고 다른 계정이 됐다: 옛 계정의 연결을 붙들고 있지 않는다.
        if (active && connectedToken !== null && options.getToken() !== connectedToken) {
          stop();
          void connect();
        }
        return;
      }
      active = next;
      retryMs = RETRY_FIRST_MS;
      everConnected = false;
      if (active) void connect();
      else stop();
    },
    reconnect() {
      if (!active) return;
      stop();
      void connect();
    },
  };
}
