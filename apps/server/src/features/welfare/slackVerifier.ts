import { SECOND_MS } from '../../lib/clock.js';

export type SlackTokenFailure =
  /** auth.test가 토큰을 받아 주지 않았다 */
  | 'INVALID_TOKEN'
  /** chat:write 권한이 없다 */
  | 'MISSING_SCOPE'
  /** 시험 DM을 보내지 못했다 (봇이 그 워크스페이스에 없거나 차단됨) */
  | 'DM_FAILED'
  /** 슬랙에 닿지 못했다 */
  | 'UNREACHABLE';

export type SlackTokenCheck =
  | { ok: true; botName: string; workspace: string }
  | { ok: false; reason: SlackTokenFailure };

export interface SlackTestMessage {
  slackId: string;
  text: string;
}

/** 팀이 등록하려는 봇 토큰이 실제로 쓸 수 있는 것인지 슬랙에 확인한다. 절대 던지지 않는다. */
export interface SlackTokenVerifier {
  verify(token: string, testMessage: SlackTestMessage): Promise<SlackTokenCheck>;
}

const SLACK_API = 'https://slack.com/api';
const TIMEOUT_MS = 10 * SECOND_MS;
const REQUIRED_SCOPE = 'chat:write';
const SCOPES_HEADER = 'x-oauth-scopes';
/** 시험 DM이 이 오류로 실패했다면 받는 사람이 아니라 토큰·권한 문제다. */
const TOKEN_ERRORS: readonly string[] = ['invalid_auth', 'not_authed', 'token_revoked', 'account_inactive'];
const SCOPE_ERROR = 'missing_scope';

interface SlackReply {
  body: Record<string, unknown>;
  scopes: string[];
}

const field = (body: Record<string, unknown>, key: string): string =>
  typeof body[key] === 'string' ? body[key] : '';

export function createSlackTokenVerifier(fetchImpl: typeof fetch = fetch): SlackTokenVerifier {
  /** HTTP 오류·시간 초과·JSON이 아닌 답은 null (슬랙에 닿지 못한 것으로 본다) */
  const callSlack = async (token: string, method: string, payload: object): Promise<SlackReply | null> => {
    try {
      const response = await fetchImpl(`${SLACK_API}/${method}`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${token}`,
          'content-type': 'application/json; charset=utf-8',
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!response.ok) return null;
      const body: unknown = await response.json();
      if (typeof body !== 'object' || body === null) return null;
      const scopes = (response.headers.get(SCOPES_HEADER) ?? '')
        .split(',')
        .map((scope) => scope.trim())
        .filter((scope) => scope !== '');
      return { body: { ...body }, scopes };
    } catch {
      return null;
    }
  };

  return {
    async verify(token, testMessage) {
      const auth = await callSlack(token, 'auth.test', {});
      if (!auth) return { ok: false, reason: 'UNREACHABLE' };
      if (auth.body['ok'] !== true) return { ok: false, reason: 'INVALID_TOKEN' };
      if (!auth.scopes.includes(REQUIRED_SCOPE)) return { ok: false, reason: 'MISSING_SCOPE' };

      const dm = await callSlack(token, 'chat.postMessage', {
        channel: testMessage.slackId,
        text: testMessage.text,
      });
      if (!dm) return { ok: false, reason: 'UNREACHABLE' };
      if (dm.body['ok'] !== true) {
        const error = field(dm.body, 'error');
        if (TOKEN_ERRORS.includes(error)) return { ok: false, reason: 'INVALID_TOKEN' };
        return { ok: false, reason: error === SCOPE_ERROR ? 'MISSING_SCOPE' : 'DM_FAILED' };
      }
      return { ok: true, botName: field(auth.body, 'user'), workspace: field(auth.body, 'team') };
    },
  };
}
