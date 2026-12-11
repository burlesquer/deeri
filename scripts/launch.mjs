// 서버와 데스크톱 앱을 한 번에 띄운다. 서버가 요청을 받을 수 있게 된 뒤에 앱을 시작한다.
import { spawn } from 'node:child_process';
import net from 'node:net';

const HOST = '127.0.0.1';
const WAIT_MS = 90_000;
const POLL_MS = 300;

function portOpen(port) {
  return new Promise((resolve) => {
    const socket = net.connect({ port, host: HOST });
    socket.once('connect', () => { socket.destroy(); resolve(true); });
    socket.once('error', () => resolve(false));
  });
}

async function waitForPort(port, stillRunning) {
  const deadline = Date.now() + WAIT_MS;
  while (Date.now() < deadline && stillRunning()) {
    if (await portOpen(port)) return true;
    await new Promise((r) => setTimeout(r, POLL_MS));
  }
  return false;
}

/**
 * @param {{ label: string, port: number, serverScript: string, desktopEnv?: Record<string, string> }} options
 *   serverScript: @deeri/server 의 npm 스크립트 이름. desktopEnv: 데스크톱 앱에만 더해 줄 환경 변수.
 */
export async function launch({ label, port, serverScript, desktopEnv = {} }) {
  const children = [];
  let closing = false;
  const shutdown = (code) => {
    if (closing) return;
    closing = true;
    for (const child of children) if (!child.killed) child.kill();
    process.exit(code);
  };
  const run = (workspace, script, env = {}) => {
    const child = spawn('npm', ['run', script, '-w', workspace], {
      stdio: 'inherit',
      shell: true,
      env: { ...process.env, ...env },
    });
    children.push(child);
    child.on('exit', (code) => shutdown(code ?? 0));
    return child;
  };
  process.on('SIGINT', () => shutdown(0));
  process.on('SIGTERM', () => shutdown(0));

  if (await portOpen(port)) {
    process.stderr.write(`[${label}] ${HOST}:${port} 를 이미 다른 프로세스가 쓰고 있습니다. 먼저 종료해 주세요.\n`);
    process.exit(1);
  }
  run('@deeri/server', serverScript);
  if (await waitForPort(port, () => !closing)) {
    run('@deeri/desktop', 'dev', desktopEnv);
  } else {
    process.stderr.write(`[${label}] 서버가 ${WAIT_MS / 1000}초 안에 ${HOST}:${port} 에서 뜨지 않았습니다. 위 서버 로그를 확인하세요.\n`);
    shutdown(1);
  }
}
