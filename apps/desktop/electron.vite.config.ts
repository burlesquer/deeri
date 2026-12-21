import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'electron-vite';
import { loadEnv, type Plugin } from 'vite';
import { checkReleaseApiUrl } from './src/main/env';

const require = createRequire(import.meta.url);
const galmuriDist = resolve(dirname(require.resolve('galmuri/package.json')), 'dist');

/**
 * 번들에 포함해야 하는 워크스페이스 의존성 (TS 소스를 그대로 내보내는 패키지와 그 의존성).
 * 우리카드 수집기(@deeri/welfare-collector)는 메인 프로세스 번들에 들어가고,
 * 그것이 쓰는 puppeteer-core는 번들하지 않는다(package.json의 dependencies라 실행 때 node_modules에서 읽는다).
 */
const BUNDLED_DEPS = ['@deeri/shared', '@deeri/welfare-collector', 'zod'];

const DEV_CSP =
  "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; " +
  "img-src 'self' data:; font-src 'self'; connect-src 'self' ws:; base-uri 'none'; form-action 'none'";

/**
 * HTML에는 운영용의 엄격한 CSP를 적어 두고, 개발 서버(HMR, React Refresh)에서만 완화한다.
 */
function devCsp(): Plugin {
  return {
    name: 'deeri-dev-csp',
    apply: 'serve',
    transformIndexHtml(html) {
      return html.replace(
        /(<meta http-equiv="Content-Security-Policy" content=")[^"]*(")/,
        `$1${DEV_CSP}$2`,
      );
    },
  };
}

/** 설치본 빌드(`--mode release`)의 이름. 서버 주소는 .env.release 의 MAIN_VITE_DEERI_API_URL 에서 읽는다. */
const RELEASE_MODE = 'release';

/** 서버 주소 없이, 또는 https가 아닌 주소로 설치본이 만들어지지 않게 빌드를 멈춘다. */
function assertReleaseApiUrl(mode: string): void {
  if (mode !== RELEASE_MODE) return;
  const reason = checkReleaseApiUrl(loadEnv(mode, __dirname, 'MAIN_VITE_')['MAIN_VITE_DEERI_API_URL']);
  if (reason) throw new Error(reason);
}

export default defineConfig(({ mode }) => {
  assertReleaseApiUrl(mode);
  return config;
});

const config = {
  main: {
    build: {
      externalizeDeps: { exclude: BUNDLED_DEPS },
      rollupOptions: {
        input: { index: resolve(__dirname, 'src/main/index.ts') },
        // 쓸 때에야 읽는 모듈(puppeteer-core)도 전처럼 require로 읽는다: import()로 두면 같은 패키지의 다른 빌드(ESM)를 읽게 된다.
        output: { dynamicImportInCjs: false },
      },
    },
  },
  preload: {
    build: {
      externalizeDeps: { exclude: BUNDLED_DEPS },
      rollupOptions: { input: { index: resolve(__dirname, 'src/preload/index.ts') } },
    },
  },
  renderer: {
    root: resolve(__dirname, 'src/renderer'),
    plugins: [react(), devCsp()],
    resolve: {
      alias: { '@galmuri': galmuriDist },
    },
    build: {
      rollupOptions: {
        input: {
          pet: resolve(__dirname, 'src/renderer/pet/index.html'),
          panel: resolve(__dirname, 'src/renderer/panel/index.html'),
        },
      },
    },
  },
};
