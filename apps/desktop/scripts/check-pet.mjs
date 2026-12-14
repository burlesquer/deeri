// 빌드한 앱(out/)을 실제로 띄워 캐릭터 창의 동작을 확인한다. 릴리스 워크플로가 macOS에서 돌린다(Windows에서도 돈다).
// 실행: node scripts/check-pet.mjs   (먼저 `npm run build`나 `npm run dist:mac`으로 out/을 만들어 둔다)
// 확인하는 것: 창 크기(화면보다 큰 투명 창), 크기 조절 키, 화면 맨 위 배치와 메뉴 방향, macOS의 Dock 메뉴와 Dock 누르기.
// 결과는 dist/smoke/check-pet.txt, 화면 캡처는 dist/smoke/check-*.png (macOS에서만).
// 키는 webContents.sendInputEvent로 넣는다: 앱의 키 처리(before-input-event)는 그대로 타지만 OS의 키보드를 거치지는 않는다.
// 설치본(Deeri.app)이 아니라 node_modules의 Electron으로 out/을 띄운다: 서명, Info.plist, asar는 smoke-mac.sh가 본다.
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, openSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const electronPath = require('electron');
const puppeteer = require('puppeteer-core');

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'dist', 'smoke');
const isMac = process.platform === 'darwin';
const INSPECT_PORT = 9229;
const CDP_PORT = 9333;
const WINDOW_SIZE = { width: 560, height: 1220 };
const CHARACTER_WIDTH = 96;
/** 크기 조절 키에 쓰는 보조 키와, 무시되어야 하는 다른 쪽 보조 키 */
const MOD = isMac ? 'meta' : 'control';
const OTHER_MOD = isMac ? 'control' : 'meta';
/** 저장된 자리: 화면 왼쪽 위 바깥. 앱이 캐릭터를 화면 맨 위 왼쪽 구석에 붙여야 한다. */
const TOP_LEFT = { x: -56, y: -532 };
/** 화면이 이보다 작으면 메뉴 방향과 "화면 안" 확인은 화면 탓에 어긋날 수 있다: 실패로 치지 않고 건너뛴다. */
const ROOMY = { width: 800, height: 700 };
const MAIN_EVAL_TIMEOUT_MS = 10_000;
const LAUNCH_TIMEOUT_MS = 60_000;
const TOOL_TIMEOUT_MS = 15_000;

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const results = [];
function record(state, name, detail = '') {
  results.push({ state, name, detail });
  process.stdout.write(`[check-pet] ${state.padEnd(4)} ${name}${detail ? ` | ${detail}` : ''}\n`);
}
const check = (name, ok, detail) => record(ok ? 'ok' : 'FAIL', name, detail);
const skip = (name, detail) => record('skip', name, detail);
let roomy = true;
/** 화면 크기에 달린 확인: 화면이 너무 작은 환경에서는 어긋나도 건너뛴 것으로 적는다. */
const checkOnScreen = (name, ok, detail) => (ok || roomy ? check(name, ok, detail) : skip(name, `화면이 작음 | ${detail ?? ''}`));

async function until(read, accept, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  let value = await read();
  while (!accept(value) && Date.now() < deadline) {
    await wait(100);
    value = await read();
  }
  return value;
}

/** 메인 프로세스에서 식을 계산한다(--inspect). 값은 JSON으로 주고받는다. */
async function mainEval(body) {
  const list = await (await fetch(`http://127.0.0.1:${INSPECT_PORT}/json/list`, { signal: AbortSignal.timeout(MAIN_EVAL_TIMEOUT_MS) })).json();
  const socket = new WebSocket(list[0].webSocketDebuggerUrl);
  try {
    return await Promise.race([
      askMain(socket, body),
      wait(MAIN_EVAL_TIMEOUT_MS).then(() => {
        throw new Error('메인 프로세스가 10초 안에 답하지 않았습니다(앱이 꺼졌을 수 있습니다).');
      }),
    ]);
  } finally {
    socket.close();
  }
}

async function askMain(socket, body) {
  const dropped = () => new Error('메인 프로세스와의 연결이 끊겼습니다.');
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', () => reject(dropped()), { once: true });
  });
  const expression = `(() => { const electron = process.mainModule.require('electron');
    const pet = electron.BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('/pet/'));
    return JSON.stringify((() => { ${body} })() ?? null); })()`;
  const reply = await new Promise((resolve, reject) => {
    socket.addEventListener('message', (message) => {
      const data = JSON.parse(message.data);
      if (data.id === 1) resolve(data.result);
    });
    socket.addEventListener('close', () => reject(dropped()), { once: true });
    socket.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, returnByValue: true } }));
  });
  if (reply.exceptionDetails) throw new Error(reply.exceptionDetails.exception?.description ?? 'main eval failed');
  return JSON.parse(reply.result.value);
}

const windowState = () =>
  mainEval(`const bounds = pet.getBounds();
    return { bounds, visible: pet.isVisible(), area: electron.screen.getDisplayMatching(bounds).workArea, pageZoom: pet.webContents.getZoomFactor() };`);

const pressKey = (keyCode, modifiers) =>
  mainEval(`for (const type of ['keyDown', 'keyUp']) pet.webContents.sendInputEvent({ type, keyCode: ${JSON.stringify(keyCode)}, modifiers: ${JSON.stringify(modifiers)} });`);

function capture(name) {
  if (!isMac) return;
  spawnSync('screencapture', ['-x', join(out, `check-${name}.png`)], { timeout: TOOL_TIMEOUT_MS });
}

/** 앱을 띄우고 캐릭터 창에 붙는다. saved: 미리 넣어 둘 pet-position.json. 앱이 찍는 글은 dist/smoke/check-app-<name>.log에 남긴다. */
async function launch(name, saved) {
  const userData = mkdtempSync(join(tmpdir(), 'deeri-check-'));
  if (saved) writeFileSync(join(userData, 'pet-position.json'), JSON.stringify(saved));
  const log = openSync(join(out, `check-app-${name}.log`), 'w');
  const child = spawn(electronPath, [`--inspect=${INSPECT_PORT}`, root, `--remote-debugging-port=${CDP_PORT}`], {
    env: { ...process.env, DEERI_USER_DATA_DIR: userData },
    stdio: ['ignore', log, log],
  });
  const exited = new Promise((resolve) => child.once('exit', resolve));
  let browser = null;
  const page = await until(
    async () => {
      try {
        browser ??= await puppeteer.connect({ browserURL: `http://127.0.0.1:${CDP_PORT}`, defaultViewport: null });
        return (await browser.pages()).find((candidate) => candidate.url().includes('/pet/')) ?? null;
      } catch {
        return null;
      }
    },
    (found) => found !== null,
    LAUNCH_TIMEOUT_MS,
  );
  const stop = async () => {
    await browser?.disconnect();
    child.kill();
    await Promise.race([exited, wait(5000)]);
    if (child.exitCode === null) child.kill('SIGKILL');
    await wait(500);
  };
  if (!page) {
    await stop();
    throw new Error('캐릭터 창이 60초 안에 뜨지 않았습니다.');
  }
  try {
    await page.waitForSelector('.pet-button', { timeout: 15_000 });
  } catch (error) {
    await stop();
    throw error;
  }
  await wait(1500);
  return { page, stop, pid: child.pid };
}

/** 창 안의 요소가 화면의 어디에 있는지(없으면 null). 창 자리에 요소 자리를 더한다. */
async function onScreen(page, selector) {
  const rect = await page.evaluate((query) => {
    const element = document.querySelector(query);
    if (!element) return null;
    const box = element.getBoundingClientRect();
    return { x: box.x, y: box.y, width: box.width, height: box.height, side: element.dataset.side ?? null };
  }, selector);
  if (!rect) return null;
  const { bounds, area } = await windowState();
  const left = Math.round(bounds.x + rect.x);
  const top = Math.round(bounds.y + rect.y);
  return {
    left,
    top,
    right: Math.round(left + rect.width),
    bottom: Math.round(top + rect.height),
    width: Math.round(rect.width),
    side: rect.side,
    inside: left >= area.x && top >= area.y && left + rect.width <= area.x + area.width && top + rect.height <= area.y + area.height,
    area,
  };
}
const brief = (box) => (box ? `${box.left},${box.top}~${box.right},${box.bottom}` : '없음');
const sameSpot = (a, b) => a.x === b.x && a.y === b.y;

async function checkWindow(label) {
  const { bounds, area } = await windowState();
  roomy = area.width >= ROOMY.width && area.height >= ROOMY.height;
  check(
    `${label}: 창 크기 ${WINDOW_SIZE.width}x${WINDOW_SIZE.height}`,
    bounds.width === WINDOW_SIZE.width && bounds.height === WINDOW_SIZE.height,
    `창 ${JSON.stringify(bounds)} 작업 영역 ${JSON.stringify(area)}`,
  );
  return bounds;
}

async function checkZoomKeys(page) {
  const width = async () => (await onScreen(page, '.pet-button')).width;
  const steps = [
    ['-', [MOD], 80, '작게'],
    ['-', [MOD], 64, '작게'],
    ['-', [MOD], 48, '작게'],
    ['-', [MOD], 48, '가장 작은 크기에서 멈춤'],
    ['=', [MOD], 64, '= 로 크게(Shift 없이)'],
    ['+', [MOD, 'shift'], 80, '+ 로 크게'],
    ['-', [OTHER_MOD], 80, '다른 보조 키는 무시'],
    ['-', [], 80, '보조 키 없이는 무시'],
    ['0', [MOD], CHARACTER_WIDTH, '0 으로 원래 크기'],
    ['=', [MOD], CHARACTER_WIDTH, '원래 크기보다 커지지 않음'],
  ];
  for (const [keyCode, modifiers, expected, what] of steps) {
    await pressKey(keyCode, modifiers);
    const got = await until(width, (value) => value === expected, 1500);
    check(`크기 조절 ${[...modifiers, keyCode].join('+')}: ${what}`, got === expected, `캐릭터 너비 ${got}px (기대 ${expected}px)`);
  }
  const { pageZoom } = await windowState();
  check('크기 조절: 브라우저 확대/축소는 그대로 1', pageZoom === 1, `zoomFactor ${pageZoom}`);
}

/** 캐릭터를 눌러 메뉴를 열고 닫는다. 메뉴가 어느 쪽으로 열렸는지와, 닫은 뒤 창이 제자리로 오는지 본다. */
async function checkMenu(page, label, expectedSide) {
  const rest = (await windowState()).bounds;
  await page.click('.pet-button');
  const menu = await until(() => onScreen(page, '.pet-menu'), (box) => box !== null, 3000);
  await wait(600);
  const settled = (await onScreen(page, '.pet-menu')) ?? menu;
  const character = await onScreen(page, '.pet-button');
  const opened = (await windowState()).bounds;
  check(`${label}: 메뉴를 열어도 캐릭터가 옆으로 움직이지 않음`, opened.x === rest.x, `창 x 전 ${rest.x} 후 ${opened.x}`);
  checkOnScreen(`${label}: 메뉴가 ${expectedSide === 'up' ? '위' : '아래'}로 열림`, settled?.side === expectedSide, `방향 ${settled?.side} 메뉴 ${brief(settled)}`);
  checkOnScreen(`${label}: 메뉴가 화면 안에 있음`, settled?.inside === true, `메뉴 ${brief(settled)}`);
  check(`${label}: 메뉴를 열어도 캐릭터가 화면 안에 있음`, character?.inside === true, `캐릭터 ${brief(character)}`);
  capture(`${label}-menu`);
  await page.click('.pet-button');
  await until(() => onScreen(page, '.pet-menu'), (box) => box === null, 3000);
  const after = await until(async () => (await windowState()).bounds, (bounds) => sameSpot(bounds, rest), 3000);
  check(`${label}: 메뉴를 닫으면 창이 제자리로`, sameSpot(after, rest), `전 ${rest.x},${rest.y} 후 ${after.x},${after.y}`);
}

/** 로그인하면 메뉴가 10칸까지 길어진다: 그만한 자리를 달라고 했을 때도 캐릭터가 화면 안에 남는지 본다. */
async function checkTallMenu(page, label) {
  const rest = (await windowState()).bounds;
  const reply = await page.evaluate(() => window.deeri.pet.menuOpen(10));
  await wait(400);
  const character = await onScreen(page, '.pet-button');
  check(`${label}: 10칸 메뉴 자리를 잡아도 캐릭터가 화면 안에 있음`, reply.ok === true && character?.inside === true, `방향 ${reply.ok ? reply.data : '실패'} 캐릭터 ${brief(character)}`);
  await page.evaluate(() => window.deeri.pet.menuClose());
  const after = await until(async () => (await windowState()).bounds, (bounds) => sameSpot(bounds, rest), 3000);
  check(`${label}: 10칸 메뉴를 닫으면 창이 제자리로`, sameSpot(after, rest), `전 ${rest.x},${rest.y} 후 ${after.x},${after.y}`);
}

/** `open`이 켜져 있던 앱을 찾지 못해 빈 Electron을 하나 더 띄웠으면 끈다(우리가 띄운 앱은 남긴다). */
function killStrayElectron(ownPid) {
  const found = spawnSync('pgrep', ['-f', 'Electron.app/Contents/MacOS/Electron'], { encoding: 'utf8', timeout: TOOL_TIMEOUT_MS });
  const strays = (found.stdout ?? '').split('\n').map(Number).filter((pid) => pid > 0 && pid !== ownPid);
  for (const pid of strays) spawnSync('kill', ['-9', String(pid)], { timeout: TOOL_TIMEOUT_MS });
  return strays.length;
}

/** macOS: Dock 메뉴에서 숨기고, Dock 아이콘을 누른 것과 같은 신호로 다시 나오는지 본다. */
async function checkDock(ownPid) {
  const labels = await mainEval(`return electron.app.dock?.getMenu()?.items.map((item) => item.label) ?? null;`);
  check('Dock 메뉴에 숨기기와 업데이트 항목이 있음', Array.isArray(labels) && labels.includes('숨기기') && labels.length >= 2, `항목 ${JSON.stringify(labels)}`);
  if (!Array.isArray(labels) || labels.length === 0) return;

  await mainEval(`electron.app.dock.getMenu().items[0].click();`);
  const hidden = await until(async () => (await windowState()).visible, (visible) => visible === false, 5000);
  check('Dock 메뉴의 숨기기로 캐릭터가 숨음', hidden === false);
  const relabeled = await mainEval(`return electron.app.dock.getMenu().items[0].label;`);
  check('숨긴 뒤 Dock 메뉴가 보이기로 바뀜', relabeled === '보이기', `항목 ${relabeled}`);
  if (hidden !== false) return;

  // 이미 켜진 앱을 다시 열면 macOS는 Dock 아이콘을 눌렀을 때와 같은 신호(reopen)를 보낸다.
  const bundle = join(dirname(electronPath), '..', '..');
  const opened = spawnSync('open', ['-a', bundle], { encoding: 'utf8', timeout: TOOL_TIMEOUT_MS });
  const shown = await until(async () => (await windowState()).visible, (visible) => visible === true, 6000);
  const strays = killStrayElectron(ownPid);
  const how = `open 종료 코드 ${opened.status}${opened.stderr ? ` (${opened.stderr.trim()})` : ''}, 따로 뜬 Electron ${strays}개`;
  if (shown === true) {
    check('Dock 아이콘을 누르면(다시 열기 신호) 캐릭터가 나옴', true, how);
    capture('dock-shown');
    return;
  }
  // 이 확인 환경에서 신호가 오지 않았으면 앱의 처리만이라도 본다.
  await mainEval(`electron.app.emit('activate', {}, false);`);
  const fallback = await until(async () => (await windowState()).visible, (visible) => visible === true, 5000);
  check('activate를 받으면 캐릭터가 나옴(신호를 직접 넣음)', fallback === true);
  skip('Dock 아이콘을 누르면(다시 열기 신호) 캐릭터가 나옴', `${how}: 신호가 앱까지 오지 않아 직접 넣어 확인`);
}

async function sceneDefault() {
  const app = await launch('default', null);
  try {
    await checkWindow('기본 자리');
    const character = await onScreen(app.page, '.pet-button');
    checkOnScreen('기본 자리: 캐릭터가 화면 안에 있음', character?.inside === true, `캐릭터 ${brief(character)}`);
    capture('default');
    await checkZoomKeys(app.page);
    await checkMenu(app.page, '기본 자리', 'up');
    await checkTallMenu(app.page, '기본 자리');
    if (isMac) await checkDock(app.pid);
  } finally {
    await app.stop();
  }
}

async function sceneTop() {
  const app = await launch('top', TOP_LEFT);
  try {
    const bounds = await checkWindow('맨 위');
    const character = await onScreen(app.page, '.pet-button');
    const gap = character ? character.top - character.area.y : null;
    check('맨 위: 캐릭터가 화면 맨 위에 붙음', character?.inside === true && gap !== null && gap <= 16, `캐릭터 ${brief(character)} 화면 위쪽과의 간격 ${gap}px`);
    check('맨 위: 창이 화면 위로 넘어가 있음', bounds.y < (character?.area.y ?? 0), `창 y ${bounds.y}`);
    capture('top');
    await checkMenu(app.page, '맨 위', 'down');
    await checkTallMenu(app.page, '맨 위');
    for (let step = 0; step < 3; step += 1) await pressKey('-', [MOD]);
    const small = await until(() => onScreen(app.page, '.pet-button'), (box) => box?.width === 48, 2000);
    check('맨 위: 작게 줄여도 캐릭터가 화면 안에 있음', small?.width === 48 && small.inside, `캐릭터 ${brief(small)}`);
    await checkMenu(app.page, '맨 위(작게)', 'down');
  } finally {
    await app.stop();
  }
}

mkdirSync(out, { recursive: true });
try {
  await sceneDefault();
  await sceneTop();
} catch (error) {
  record('FAIL', '확인을 끝까지 하지 못함', error instanceof Error ? (error.stack ?? error.message) : String(error));
}
writeFileSync(join(out, 'check-pet.txt'), `${results.map((entry) => `${entry.state}\t${entry.name}\t${entry.detail}`).join('\n')}\n`);
const failed = results.filter((entry) => entry.state === 'FAIL').length;
process.stdout.write(`[check-pet] ${failed === 0 ? '통과' : `실패 ${failed}건`} (확인 ${results.length}건, 건너뜀 ${results.filter((entry) => entry.state === 'skip').length}건)\n`);
process.exit(failed === 0 ? 0 : 1);
