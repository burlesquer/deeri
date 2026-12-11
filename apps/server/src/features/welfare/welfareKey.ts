import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { SECRET_KEY_BYTES } from './secretBox.js';

const KEY_FILE = 'welfare.key';
const IN_MEMORY = ':memory:';

interface KeyConfig {
  databasePath: string;
  welfareSecretKey: Buffer | undefined;
}

/** DB 파일 옆의 복리후생비 자료 폴더: 개발용 키 파일과 캡처가 여기에 있다. */
export function welfareDataDir(databasePath: string): string {
  return dirname(resolve(databasePath));
}

export function capturesDirFor(databasePath: string): string {
  return join(welfareDataDir(databasePath), 'welfare', 'captures');
}

/**
 * 암호화 키를 정한다. WELFARE_SECRET_KEY가 있으면 그것을 쓴다.
 * 없으면(개발) DB 옆 welfare.key 파일의 키를 쓰고, 파일도 없으면 한 번 만들어 둔다.
 * 운영에서는 loadConfig가 키 없이 시작하는 것을 이미 막았다.
 */
export function resolveWelfareKey(config: KeyConfig, warn: (message: string) => void): Buffer {
  if (config.welfareSecretKey) return config.welfareSecretKey;
  if (config.databasePath === IN_MEMORY) return randomBytes(SECRET_KEY_BYTES);

  const path = join(welfareDataDir(config.databasePath), KEY_FILE);
  if (existsSync(path)) {
    const key = Buffer.from(readFileSync(path, 'utf8').trim(), 'base64');
    if (key.length !== SECRET_KEY_BYTES) {
      throw new Error(`Welfare key file ${path} is not a base64-encoded ${SECRET_KEY_BYTES}-byte key`);
    }
    return key;
  }
  const key = randomBytes(SECRET_KEY_BYTES);
  mkdirSync(dirname(path), { recursive: true });
  // wx: 이미 있으면 덮어쓰지 않는다. 0600: 소유자만 읽고 쓴다.
  writeFileSync(path, `${key.toString('base64')}\n`, { mode: 0o600, flag: 'wx' });
  warn(
    `WELFARE_SECRET_KEY is not set: generated a development-only key at ${path}. ` +
      'Set WELFARE_SECRET_KEY in production; losing this file makes stored team 슬랙 tokens and card numbers unreadable.',
  );
  return key;
}
