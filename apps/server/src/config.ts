import { z } from 'zod';

const LOOPBACK_HOSTS: readonly string[] = ['127.0.0.1', '::1', 'localhost'];

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(8787),
  HOST: z.string().trim().min(1).default('127.0.0.1'),
  DATABASE_PATH: z.string().min(1).default('./data/deeri.sqlite'),
  SLACK_BOT_TOKEN: z.string().trim().min(1).optional(),
  /** 인증번호를 슬랙 대신 응답(devCode)으로 돌려주는 개발용 발신기. '1'일 때만 켜진다. */
  ALLOW_DEV_SENDER: z.enum(['0', '1'], { message: "must be '1' (enable) or '0'/blank" }).default('0'),
  /** 팀 슬랙 봇 토큰 암호화 키. base64로 적은 32바이트. 운영에서는 필수 */
  WELFARE_SECRET_KEY: z.string().trim().min(1).optional(),
  /**
   * '1'이면 X-Forwarded-For의 주소를 접속자 주소로 본다(IP별 요청 제한이 이 주소로 센다).
   * 서버 앞에 리버스 프록시가 있고, 서버 포트가 프록시에서만 닿을 때만 켠다.
   * 직접 노출된 서버에서 켜면 누구나 헤더로 주소를 속여 요청 제한을 피할 수 있다.
   */
  TRUST_PROXY: z.enum(['0', '1'], { message: "TRUST_PROXY must be '1' (enable) or '0'/blank" }).default('0'),
  /** 공공데이터포털 "특일 정보" 서비스 키(선택). 없으면 날짜가 고정된 공휴일만 내려 주고 밖으로 나가지 않는다. */
  HOLIDAY_API_KEY: z.string().trim().min(1).optional(),
  /**
   * 운영자의 로그인 아이디(선택, 비밀 값 아님). 대소문자를 가리지 않는다. 없으면 운영자가 없다.
   * 운영자는 이 설정으로만 정한다: 앱이나 API로 지정하거나 넘길 수 없다.
   */
  OPERATOR_LOGIN_ID: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9_]{4,20}$/, 'OPERATOR_LOGIN_ID must be a login ID (4-20 letters, digits or _)')
    .optional(),
});

const WELFARE_KEY_BYTES = 32;

export interface Config {
  nodeEnv: 'development' | 'test' | 'production';
  port: number;
  host: string;
  databasePath: string;
  slackBotToken: string | undefined;
  /** 토큰이 없고, ALLOW_DEV_SENDER=1이고, 운영이 아니고, 루프백에만 바인드할 때만 true */
  devSenderEnabled: boolean;
  /** 설정하지 않았으면 undefined. 개발에서는 welfareKey.ts가 파일에 만들어 둔 키를 쓴다. 운영에서는 항상 있다. */
  welfareSecretKey: Buffer | undefined;
  /** 리버스 프록시가 알려 주는 접속자 주소(X-Forwarded-For)를 믿을지 */
  trustProxy: boolean;
  /** 공휴일을 받아 올 서비스 키. 설정하지 않았으면 undefined */
  holidayApiKey: string | undefined;
  /** 운영자의 로그인 아이디(소문자). 설정하지 않았으면 undefined: 운영자가 없다 */
  operatorLoginId: string | undefined;
}

type Env = Record<string, string | undefined>;
type ParsedEnv = z.infer<typeof envSchema>;

/** `.env`에 `KEY=`처럼 비워 둔 값은 설정하지 않은 것으로 본다. */
function withoutBlankValues(env: Env): Env {
  return Object.fromEntries(
    Object.entries(env).filter(([, value]) => value !== undefined && value.trim() !== ''),
  );
}

function noSenderError(reason: string): Error {
  return new Error(
    [
      `인증번호를 보낼 방법이 없어 서버를 시작하지 않습니다. (${reason})`,
      '  1) SLACK_BOT_TOKEN 을 설정하거나,',
      '  2) 로컬 개발이라면 ALLOW_DEV_SENDER=1 로 켜고 HOST 를 127.0.0.1 / ::1 / localhost 로 두세요.',
      `Refusing to start: no way to deliver verification codes (${reason}).`,
      '  1) set SLACK_BOT_TOKEN, or',
      '  2) for local development set ALLOW_DEV_SENDER=1 with HOST on loopback (127.0.0.1 / ::1 / localhost).',
      '     The dev sender returns the code in the API response, so it is never allowed in production or on a non-loopback HOST.',
    ].join('\n'),
  );
}

/** 토큰이 없을 때 개발용 발신기를 써도 되는지 확인한다. 안 되면 시작을 막는다. */
function assertDevSenderAllowed(env: ParsedEnv): void {
  if (env.ALLOW_DEV_SENDER !== '1') {
    throw noSenderError('SLACK_BOT_TOKEN is not set and ALLOW_DEV_SENDER is not 1');
  }
  if (env.NODE_ENV === 'production') {
    throw noSenderError('SLACK_BOT_TOKEN is required when NODE_ENV=production');
  }
  if (!LOOPBACK_HOSTS.includes(env.HOST.toLowerCase())) {
    throw noSenderError(`ALLOW_DEV_SENDER=1 needs a loopback HOST, got ${env.HOST}`);
  }
}

/** 키 값은 오류 문구에 넣지 않는다. */
function welfareKeyError(reason: string): Error {
  return new Error(
    [
      `복리후생비 암호화 키가 올바르지 않아 서버를 시작하지 않습니다. (${reason})`,
      '  WELFARE_SECRET_KEY 에 base64로 적은 32바이트 키를 설정하세요.',
      "  만들기: node -e \"console.log(require('crypto').randomBytes(32).toString('base64'))\"",
      `Refusing to start: bad welfare encryption key (${reason}).`,
      '  Set WELFARE_SECRET_KEY to a base64-encoded 32-byte key. It encrypts the stored team 슬랙 bot tokens,',
      '  so it is required when NODE_ENV=production and must stay the same across restarts.',
    ].join('\n'),
  );
}

function welfareKeyOf(env: ParsedEnv): Buffer | undefined {
  if (!env.WELFARE_SECRET_KEY) {
    if (env.NODE_ENV === 'production') {
      throw welfareKeyError('WELFARE_SECRET_KEY is required when NODE_ENV=production');
    }
    return undefined;
  }
  const key = Buffer.from(env.WELFARE_SECRET_KEY, 'base64');
  if (key.length !== WELFARE_KEY_BYTES) {
    throw welfareKeyError(`WELFARE_SECRET_KEY must decode to ${WELFARE_KEY_BYTES} bytes`);
  }
  return key;
}

export function loadConfig(env: Env = process.env): Config {
  const parsed = envSchema.safeParse(withoutBlankValues(env));
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration - ${details}`);
  }
  const { NODE_ENV, PORT, HOST, DATABASE_PATH, SLACK_BOT_TOKEN } = parsed.data;
  if (!SLACK_BOT_TOKEN) assertDevSenderAllowed(parsed.data);
  return {
    nodeEnv: NODE_ENV,
    port: PORT,
    host: HOST,
    databasePath: DATABASE_PATH,
    slackBotToken: SLACK_BOT_TOKEN,
    devSenderEnabled: !SLACK_BOT_TOKEN,
    welfareSecretKey: welfareKeyOf(parsed.data),
    trustProxy: parsed.data.TRUST_PROXY === '1',
    holidayApiKey: parsed.data.HOLIDAY_API_KEY,
    operatorLoginId: parsed.data.OPERATOR_LOGIN_ID?.toLowerCase(),
  };
}
