// 목업 환경의 주소와, 목업 서버를 보는 데스크톱 앱의 환경 변수.
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const MOCK_PORT = 8788;
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export function refuseInProduction(label) {
  if (process.env.NODE_ENV !== 'production') return;
  process.stderr.write(`[${label}] NODE_ENV=production 에서는 목업 환경을 띄우지 않습니다.\n`);
  process.exit(1);
}

/** 팀원 앱의 번호(1~9)마다 쓰는 폴더. 번호가 없으면 1번이다. 잘못된 번호면 null */
export function memberFolder(number = '1') {
  if (!/^[1-9]$/.test(number)) return null;
  return number === '1' ? '.mock-user-data-member' : `.mock-user-data-member-${number}`;
}

/** 앱마다 폴더가 달라야 로그인이 섞이지 않고, 앱 여러 개를 함께 띄울 수 있다. */
export const mockDesktopEnv = (userDataFolder, { realAsana = false } = {}) => ({
  DEERI_API_URL: `http://127.0.0.1:${MOCK_PORT}`,
  DEERI_WELFARE_DRIVER: 'fake',
  // 회의실 예약은 가짜 아사나로: 토큰 없이 열리고, 만든 예약은 앱을 끄면 사라진다.
  // realAsana면 진짜 아사나로: 앱에서 토큰을 넣어야 열리고, 만든 예약은 실제 아사나 작업이 된다.
  DEERI_ASANA_DRIVER: realAsana ? 'asana' : 'fake',
  // 평소 쓰는 앱의 로그인·설정과 섞이지 않게 목업 전용 폴더를 쓴다.
  DEERI_USER_DATA_DIR: resolve(repoRoot, 'apps', 'desktop', userDataFolder),
});
