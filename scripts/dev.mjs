// 개발 서버와 데스크톱 앱을 한 번에 띄운다.
import { launch } from './launch.mjs';

await launch({ label: 'dev', port: Number(process.env.PORT ?? 8787), serverScript: 'dev' });
