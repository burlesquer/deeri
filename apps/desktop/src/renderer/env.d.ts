/// <reference types="vite/client" />
import type { DeeriApi } from '../common/api';

declare global {
  interface Window {
    /** preload가 contextBridge로 내보낸 API */
    readonly deeri: DeeriApi;
  }
}
