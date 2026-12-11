import type { VerificationPurpose } from '@deeri/shared';

export interface VerificationMessage {
  slackId: string;
  code: string;
  purpose: VerificationPurpose;
}

export interface SendResult {
  /** 개발용 발신기만 채운다. 응답으로 그대로 내려간다. */
  devCode?: string;
}

/** 발신기가 쓰는 최소한의 로거 (Fastify의 request.log와 호환) */
export interface SenderLogger {
  info(fields: object, message: string): void;
}

/** 슬랙 멤버에게 메시지를 전달한다. 실패하면 던진다. */
export interface VerificationSender {
  /** 인증번호 */
  send(message: VerificationMessage, log: SenderLogger): Promise<SendResult>;
  /** 일반 알림 (팀 가입 요청·승인·거절 등) */
  notify(slackId: string, text: string, log: SenderLogger): Promise<void>;
}

const SLACK_POST_MESSAGE_URL = 'https://slack.com/api/chat.postMessage';
const SLACK_TIMEOUT_MS = 10_000;
/** 슬랙이 속도 제한(HTTP 429 / ratelimited)으로 답했을 때만 다시 보낸다. */
const MAX_RATE_LIMIT_RETRIES = 2;
/** 재시도 사이에 기다리는 시간의 합. 이보다 오래 기다리라고 하면 바로 실패로 돌려준다. */
const MAX_TOTAL_RETRY_WAIT_MS = 10_000;
const DEFAULT_RETRY_AFTER_MS = 1_000;
const HTTP_TOO_MANY_REQUESTS = 429;
const SLACK_RATE_LIMITED_ERROR = 'ratelimited';

export type Sleep = (ms: number) => Promise<void>;
const realSleep: Sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** 한 번 보낸 결과: 끝났거나, 얼마 뒤에 다시 보내라는 답을 받았거나 */
type PostOutcome = { done: true } | { done: false; retryAfterMs: number };

/** Retry-After(초). 없거나 읽을 수 없으면 기본값. */
function retryAfterMsOf(response: Response): number {
  const seconds = Number(response.headers.get('retry-after'));
  return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : DEFAULT_RETRY_AFTER_MS;
}
export const CODE_TTL_MINUTES = 5;

/** 슬랙이 { ok: false, error }로 답했다. code는 슬랙의 오류 이름(invalid_auth, channel_not_found 등). */
export class SlackApiError extends Error {
  readonly code: string;

  constructor(method: string, code: string) {
    super(`Slack ${method} failed: ${code}`);
    this.name = 'SlackApiError';
    this.code = code;
  }
}

const PURPOSE_LABEL: Readonly<Record<VerificationPurpose, string>> = {
  signup: '회원가입',
  reset: '비밀번호 재설정',
};

function messageText({ code, purpose }: VerificationMessage): string {
  return [
    `[deeri] ${PURPOSE_LABEL[purpose]} 인증번호: *${code}*`,
    `${CODE_TTL_MINUTES}분 안에 앱에 입력해 주세요. 요청한 적이 없다면 이 메시지를 무시하세요.`,
  ].join('\n');
}

/** 슬랙 "TMT bot"으로 멤버에게 DM을 보낸다. */
export class SlackSender implements VerificationSender {
  readonly #token: string;
  readonly #fetch: typeof fetch;
  readonly #sleep: Sleep;

  constructor(token: string, fetchImpl: typeof fetch = fetch, sleep: Sleep = realSleep) {
    this.#token = token;
    this.#fetch = fetchImpl;
    this.#sleep = sleep;
  }

  async send(message: VerificationMessage, _log?: SenderLogger): Promise<SendResult> {
    await this.#postMessage(message.slackId, messageText(message));
    return {};
  }

  async notify(slackId: string, text: string, _log?: SenderLogger): Promise<void> {
    await this.#postMessage(slackId, text);
  }

  /** 속도 제한이면 Retry-After만큼 기다렸다가 다시 보낸다. 횟수와 총 대기 시간에 상한이 있다. */
  async #postMessage(channel: string, text: string): Promise<void> {
    let waitedMs = 0;
    for (let retries = 0; ; retries += 1) {
      const outcome = await this.#postOnce(channel, text);
      if (outcome.done) return;
      const totalWaitMs = waitedMs + outcome.retryAfterMs;
      if (retries >= MAX_RATE_LIMIT_RETRIES || totalWaitMs > MAX_TOTAL_RETRY_WAIT_MS) {
        throw new Error(`Slack rate limit: gave up after ${retries} retries, ${waitedMs}ms waited`);
      }
      await this.#sleep(outcome.retryAfterMs);
      waitedMs = totalWaitMs;
    }
  }

  async #postOnce(channel: string, text: string): Promise<PostOutcome> {
    const response = await this.#fetch(SLACK_POST_MESSAGE_URL, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${this.#token}`,
        'content-type': 'application/json; charset=utf-8',
      },
      body: JSON.stringify({ channel, text }),
      signal: AbortSignal.timeout(SLACK_TIMEOUT_MS),
    });
    if (response.status === HTTP_TOO_MANY_REQUESTS) {
      return { done: false, retryAfterMs: retryAfterMsOf(response) };
    }
    if (!response.ok) {
      throw new Error(`Slack responded with HTTP ${response.status}`);
    }
    const body: unknown = await response.json();
    if (isSlackOk(body)) return { done: true };
    if (slackErrorOf(body) === SLACK_RATE_LIMITED_ERROR) {
      return { done: false, retryAfterMs: retryAfterMsOf(response) };
    }
    throw new SlackApiError('chat.postMessage', slackErrorOf(body));
  }
}

function isSlackOk(body: unknown): boolean {
  return typeof body === 'object' && body !== null && 'ok' in body && body.ok === true;
}

function slackErrorOf(body: unknown): string {
  if (typeof body === 'object' && body !== null && 'error' in body) {
    return String(body.error);
  }
  return 'unknown_error';
}

/** 슬랙 토큰이 없는 개발 환경용. 코드를 로그에 남기고 응답으로 돌려준다. */
export class DevSender implements VerificationSender {
  async send(message: VerificationMessage, log: SenderLogger): Promise<SendResult> {
    log.info(
      { slackId: message.slackId, purpose: message.purpose, devCode: message.code },
      'DEV MODE: verification code was not sent to Slack',
    );
    return { devCode: message.code };
  }

  async notify(slackId: string, text: string, log: SenderLogger): Promise<void> {
    // 본문에는 금액·가맹점 같은 개인 내역이 들어갈 수 있다. 길이만 남긴다.
    log.info({ slackId, length: text.length }, 'DEV MODE: notification was not sent to Slack');
  }
}

export interface SenderConfig {
  slackBotToken: string | undefined;
  /** loadConfig가 계산한 값. 토큰이 없고, 명시적으로 켰고, 루프백에서만 true가 된다. */
  devSenderEnabled: boolean;
}

/** 토큰이 있으면 항상 Slack. DevSender는 기본값이 아니라 명시적으로 켰을 때만 쓴다. */
export function createSender(config: SenderConfig): VerificationSender {
  if (config.slackBotToken) return new SlackSender(config.slackBotToken);
  if (config.devSenderEnabled) return new DevSender();
  throw new Error('No verification sender: set SLACK_BOT_TOKEN, or ALLOW_DEV_SENDER=1 on loopback');
}
