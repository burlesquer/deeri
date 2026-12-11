import {
  formatCardNumber,
  WELFARE_LIMITS,
  welfareSlackTokenSchema,
  welfareVerifySchema,
  type WelfareSlackTokenRequest,
  type WelfareVerifyRequest,
} from '@deeri/shared';

/** 입력 검증. (순수 계산) 규칙은 서버와 같은 공유 스키마를 쓴다. */
export interface VerifyFormValues {
  cardLoginId: string;
  cardPassword: string;
  /** 화면에 보이는 그대로(1234-5678-9012-3456). 검증할 때 숫자 16자리로 정리된다. */
  cardNumber: string;
}

export const EMPTY_VERIFY_FORM: VerifyFormValues = { cardLoginId: '', cardPassword: '', cardNumber: '' };

export type VerifyFormErrors = Partial<Record<keyof VerifyFormValues, string>>;

export type VerifyFormResult =
  | { ok: true; data: WelfareVerifyRequest }
  | { ok: false; errors: VerifyFormErrors };

export const CARD_NUMBER_DIGITS = 16;
/** 줄표를 넣은 카드번호 칸의 최대 글자 수 (1234-5678-9012-3456) */
export const CARD_NUMBER_INPUT_MAX = CARD_NUMBER_DIGITS + 3;

/**
 * 카드번호 칸: 숫자만 16자리까지 남기고 4자리마다 줄표를 넣는다.
 * 공백이나 줄표가 섞인 번호를 붙여 넣어도 같은 모양이 된다.
 */
export const cardNumberInput = (raw: string): string =>
  formatCardNumber(raw.replace(/\D/g, '').slice(0, CARD_NUMBER_DIGITS));

/** 전체 번호를 받기 전에 인증한 계정: 끝 4자리만 안다. */
export const suffixOnlyCardNumber = (cardSuffix: string): string => `****-****-****-${cardSuffix}`;
export const NEEDS_FULL_CARD_NUMBER_NOTICE = '카드번호 전체가 아직 없습니다. 재인증하면 등록됩니다.';

const FIELDS: readonly (keyof VerifyFormValues)[] = ['cardLoginId', 'cardPassword', 'cardNumber'];
const isField = (key: unknown): key is keyof VerifyFormValues =>
  typeof key === 'string' && (FIELDS as readonly string[]).includes(key);

/** 우리카드 인증 폼. 칸마다 첫 오류 하나씩만 돌려준다. */
export function validateVerifyForm(values: VerifyFormValues): VerifyFormResult {
  const parsed = welfareVerifySchema.safeParse(values);
  if (parsed.success) return { ok: true, data: parsed.data };
  const errors = parsed.error.issues.reduce<VerifyFormErrors>((found, issue) => {
    const field = issue.path[0];
    return isField(field) && !found[field] ? { ...found, [field]: issue.message } : found;
  }, {});
  return { ok: false, errors };
}

export type SlackTokenResult = { ok: true; data: WelfareSlackTokenRequest } | { ok: false; message: string };

export const SLACK_TOKEN_EMPTY_MESSAGE = '봇 토큰을 입력해 주세요.';
export const SLACK_TOKEN_TOO_LONG_MESSAGE = '봇 토큰이 너무 깁니다.';

/** 슬랙 봇 토큰(xoxb-…). 앞뒤 공백은 잘라 낸다. */
export function validateSlackToken(raw: string): SlackTokenResult {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, message: SLACK_TOKEN_EMPTY_MESSAGE };
  if (trimmed.length > WELFARE_LIMITS.slackBotTokenMax) return { ok: false, message: SLACK_TOKEN_TOO_LONG_MESSAGE };
  const parsed = welfareSlackTokenSchema.safeParse({ botToken: trimmed });
  if (parsed.success) return { ok: true, data: parsed.data };
  return { ok: false, message: parsed.error.issues[0]?.message ?? SLACK_TOKEN_EMPTY_MESSAGE };
}
