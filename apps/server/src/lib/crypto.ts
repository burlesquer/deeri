import {
  createHash,
  randomBytes,
  randomInt,
  scrypt,
  timingSafeEqual,
  type ScryptOptions,
} from 'node:crypto';

const TOKEN_BYTES = 32;
const SALT_BYTES = 16;
const KEY_BYTES = 64;
const SCRYPT_PARAMS = { N: 2 ** 15, r: 8, p: 1 } as const;
/** scrypt는 약 128 * N * r 바이트를 쓴다. 기본 maxmem(32MB)으로는 모자라 넉넉히 잡는다. */
const SCRYPT_MAXMEM = 128 * SCRYPT_PARAMS.N * SCRYPT_PARAMS.r * 2;
const HASH_PREFIX = 'scrypt';

/** 세션·인증 토큰용 불투명 랜덤 문자열 (32바이트, base64url) */
export function randomToken(): string {
  return randomBytes(TOKEN_BYTES).toString('base64url');
}

export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

/** 앞자리 0을 유지하는 n자리 숫자 문자열 */
export function randomDigits(length: number): string {
  return String(randomInt(0, 10 ** length)).padStart(length, '0');
}

export function randomFromAlphabet(alphabet: string, length: number): string {
  return Array.from({ length }, () => alphabet.charAt(randomInt(0, alphabet.length))).join('');
}

/** 길이가 달라도 예외 없이, 상수 시간으로 비교한다. */
export function safeEqual(a: string, b: string): boolean {
  const left = createHash('sha256').update(a).digest();
  const right = createHash('sha256').update(b).digest();
  return timingSafeEqual(left, right);
}

function deriveKey(
  password: string,
  salt: Buffer,
  keyLength: number,
  options: ScryptOptions,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, keyLength, options, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

/** 형식: scrypt$N$r$p$salt(base64)$key(base64) */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_BYTES);
  const key = await deriveKey(password, salt, KEY_BYTES, {
    ...SCRYPT_PARAMS,
    maxmem: SCRYPT_MAXMEM,
  });
  const { N, r, p } = SCRYPT_PARAMS;
  return [HASH_PREFIX, N, r, p, salt.toString('base64'), key.toString('base64')].join('$');
}

interface ParsedHash {
  options: ScryptOptions;
  salt: Buffer;
  key: Buffer;
}

function parseHash(stored: string): ParsedHash | null {
  const [prefix, n, r, p, salt, key] = stored.split('$');
  if (prefix !== HASH_PREFIX || !salt || !key) return null;
  const [N, rNum, pNum] = [Number(n), Number(r), Number(p)];
  if (![N, rNum, pNum].every((v) => Number.isInteger(v) && v > 0)) return null;
  return {
    options: { N, r: rNum, p: pNum, maxmem: 128 * N * rNum * 2 },
    salt: Buffer.from(salt, 'base64'),
    key: Buffer.from(key, 'base64'),
  };
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parsed = parseHash(stored);
  if (!parsed || parsed.key.length === 0) return false;
  const candidate = await deriveKey(password, parsed.salt, parsed.key.length, parsed.options);
  return timingSafeEqual(candidate, parsed.key);
}
