// 목업(테스트용) 환경: 목업 서버(자기 포트·자기 DB)와, 그 서버를 보는 데스크톱 앱을 함께 띄운다.
// 우리카드도 Slack도 아사나도 쓰지 않는다. 계정 목록과 비밀번호는 서버가 시작할 때 찍어 준다.
import { launch } from './launch.mjs';
import { MOCK_PORT, mockDesktopEnv, refuseInProduction } from './mock-env.mjs';

const LABEL = 'dev:mock';

refuseInProduction(LABEL);
await launch({ label: LABEL, port: MOCK_PORT, serverScript: 'mock', desktopEnv: mockDesktopEnv('.mock-user-data') });
