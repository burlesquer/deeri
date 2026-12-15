import { resolve } from 'node:path';
import { loadConfig, type Config } from '../../src/config.js';
import { MOCK_ADMIN_LOGIN } from './plan.js';

type Env = Record<string, string | undefined>;

export const MOCK_PORT = 8788;
export const MOCK_HOST = '127.0.0.1';
/** 목업 전용 폴더. DB, 암호화 키(welfare.key), 캡처(welfare/captures)가 모두 이 안에 있어 개발 DB와 섞이지 않는다. */
export const MOCK_DATA_DIR = './data/mock';
export const MOCK_DATABASE_PATH = `${MOCK_DATA_DIR}/mock.sqlite`;
/** 예전 프로젝트 폴더 이름. 기본 위치는 이 저장소 폴더의 옆이다. */
const LEGACY_FOLDER = '복리후생비';
const LEGACY_OFF = 'off';

export class MockRefusedError extends Error {}

/**
 * 목업 서버의 설정. 실행 환경의 .env는 읽지 않고, 필요한 값만 직접 정한다:
 * 자기 포트와 자기 DB, 루프백 전용, 개발용 발신기(인증번호를 응답으로 돌려준다), Slack 토큰 없음.
 * 운영(NODE_ENV=production)에서는 실행되지 않는다.
 */
export function mockConfig(env: Env): Config {
  if (env['NODE_ENV']?.trim() === 'production') {
    throw new MockRefusedError('NODE_ENV=production: the mock environment is development-only.');
  }
  return loadConfig({
    NODE_ENV: 'development',
    PORT: String(MOCK_PORT),
    HOST: MOCK_HOST,
    DATABASE_PATH: MOCK_DATABASE_PATH,
    ALLOW_DEV_SENDER: '1',
    // 목업의 운영자는 mock_admin이다. 다른 계정으로 운영 화면을 눌러 보려면 실행할 때 아이디를 준다(예: OPERATOR_LOGIN_ID=mock_member1).
    OPERATOR_LOGIN_ID: env['OPERATOR_LOGIN_ID']?.trim() || MOCK_ADMIN_LOGIN,
  });
}

export interface LegacySource {
  /** 예전 자료를 읽을 폴더. null이면 읽지 않는다(MOCK_LEGACY_DIR=off). */
  dir: string | null;
  /** 예전 캡처 그림도 쓸지 (MOCK_LEGACY_CAPTURES=0 이면 지어낸 표 그림만 쓴다) */
  useCaptures: boolean;
}

/** 예전 자료의 위치. MOCK_LEGACY_DIR로 바꿀 수 있고, 기본은 저장소 옆의 '복리후생비' 폴더다. */
export function legacySource(env: Env, repoRoot: string): LegacySource {
  const configured = env['MOCK_LEGACY_DIR']?.trim();
  const useCaptures = env['MOCK_LEGACY_CAPTURES']?.trim() !== '0';
  if (configured?.toLowerCase() === LEGACY_OFF) return { dir: null, useCaptures };
  return {
    dir: configured === undefined || configured === '' ? resolve(repoRoot, '..', LEGACY_FOLDER) : resolve(configured),
    useCaptures,
  };
}
