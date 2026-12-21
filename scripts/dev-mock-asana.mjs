// 목업 환경에서 아사나만 진짜로 붙인다: 계정과 서버는 목업 그대로, 회의실 예약은 앱에 넣은 토큰으로 실제 아사나에 만든다.
// 로그인과 토큰이 평소 목업 앱과 섞이지 않게 폴더를 따로 쓴다. 토큰은 그 폴더의 보관함에만 저장된다.
import { launch } from './launch.mjs';
import { MOCK_PORT, mockDesktopEnv, refuseInProduction } from './mock-env.mjs';

const LABEL = 'dev:mock:asana';

refuseInProduction(LABEL);
await launch({
  label: LABEL,
  port: MOCK_PORT,
  serverScript: 'mock',
  desktopEnv: mockDesktopEnv('.mock-user-data-asana', { realAsana: true }),
});
