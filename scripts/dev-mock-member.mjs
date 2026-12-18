// 떠 있는 목업 서버에 데스크톱 앱을 하나 더 붙인다. 관리자와 팀원으로 나눠 로그인해 나란히 볼 때 쓴다.
// 뒤에 번호를 붙이면 앱을 여러 개 띄운다: npm run dev:mock:member 2
import { attach } from './launch.mjs';
import { memberFolder, MOCK_PORT, mockDesktopEnv, refuseInProduction } from './mock-env.mjs';

const LABEL = 'dev:mock:member';

refuseInProduction(LABEL);
const folder = memberFolder(process.argv[2]);
if (folder === null) {
  process.stderr.write(`[${LABEL}] 번호는 1부터 9까지입니다. 예: npm run dev:mock:member 2\n`);
  process.exit(1);
}
await attach({
  label: LABEL,
  port: MOCK_PORT,
  startWith: 'npm run dev:mock',
  desktopEnv: mockDesktopEnv(folder),
});
