/// <reference types="electron-vite/node" />

interface ImportMetaEnv {
  /** 빌드할 때 앱 안에 넣는 서버 주소. 설치본 빌드(.env.release)에서 정한다. */
  readonly MAIN_VITE_DEERI_API_URL?: string;
}
