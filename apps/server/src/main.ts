import { existsSync } from 'node:fs';
import { loadConfig } from './config.js';
import { serve } from './serve.js';

const ENV_FILE = '.env';

async function main(): Promise<void> {
  if (existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE);
  await serve(loadConfig());
}

main().catch((error: unknown) => {
  // 로거가 만들어지기 전(설정 오류 등)에도 이유를 남긴다.
  const reason = error instanceof Error ? (error.stack ?? error.message) : String(error);
  process.stderr.write(`[deeri-server] failed to start: ${reason}\n`);
  process.exit(1);
});
