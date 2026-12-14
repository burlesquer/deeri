// 목업(테스트용) 환경: 목업 서버(자기 포트·자기 DB)와, 그 서버를 보는 데스크톱 앱을 함께 띄운다.
// 우리카드도 Slack도 아사나도 쓰지 않는다. 계정 목록과 비밀번호는 서버가 시작할 때 찍어 준다.
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch } from './launch.mjs';

const MOCK_PORT = 8788;
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

if (process.env.NODE_ENV === 'production') {
  process.stderr.write('[dev:mock] NODE_ENV=production 에서는 목업 환경을 띄우지 않습니다.\n');
  process.exit(1);
}

await launch({
  label: 'dev:mock',
  port: MOCK_PORT,
  serverScript: 'mock',
  desktopEnv: {
    DEERI_API_URL: `http://127.0.0.1:${MOCK_PORT}`,
    DEERI_WELFARE_DRIVER: 'fake',
    // 회의실 예약은 가짜 아사나로: 토큰 없이 열리고, 만든 예약은 앱을 끄면 사라진다.
    DEERI_ASANA_DRIVER: 'fake',
    // 평소 쓰는 앱의 로그인·설정과 섞이지 않게 목업 전용 폴더를 쓴다.
    DEERI_USER_DATA_DIR: resolve(repoRoot, 'apps', 'desktop', '.mock-user-data'),
  },
});
