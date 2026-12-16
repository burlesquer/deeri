// 빌드한 앱(out/)을 실제로 띄워 캐릭터 창의 동작을 확인한다. 릴리스 워크플로가 macOS에서 돌린다(Windows에서도 돈다).
// 실행: node scripts/check-pet.mjs   (먼저 `npm run build`나 `npm run dist:mac`으로 out/을 만들어 둔다)
// 확인하는 것: 창 크기(화면보다 큰 투명 창), 크기 조절 키(캐릭터, Alt를 더해 메뉴), 고정 키(캐릭터, Alt를 더해 메뉴, 모두 풀기), 화면 맨 위 배치와 메뉴 방향, macOS의 Dock 메뉴와 Dock 누르기.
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
const MENU_WIDTH = 168;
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

/**
 * 앱을 띄우고 캐릭터 창에 붙는다. saved: 미리 넣어 둘 pet-position.json, files: 그 밖에 미리 넣어 둘 파일(이름 → 내용).
 * 앱이 찍는 글은 dist/smoke/check-app-<name>.log에 남긴다.
 */
async function launch(name, saved, files = {}) {
  const userData = mkdtempSync(join(tmpdir(), 'deeri-check-'));
  if (saved) writeFileSync(join(userData, 'pet-position.json'), JSON.stringify(saved));
  for (const [file, content] of Object.entries(files)) writeFileSync(join(userData, file), JSON.stringify(content));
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
  return { page, browser, stop, pid: child.pid };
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
    ['=', [MOD], 64, '= 로 크게'],
    ['=', [MOD, 'alt'], 64, 'Alt와 함께면 캐릭터는 그대로'],
    ['0', [MOD, 'alt'], 64, 'Alt와 함께면 캐릭터는 그대로'],
    ['+', [MOD, 'shift'], 64, 'Shift와 함께면 무시'],
    ['=', [MOD], 80, '= 로 한 번 더 크게'],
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

/** Alt(맥은 Option)를 더하면 캐릭터 대신 메뉴가 줄고 커진다. 메뉴를 열어 둔 채로 두 너비를 함께 본다. */
async function checkMenuZoomKeys(page) {
  await page.click('.pet-button');
  await until(() => onScreen(page, '.pet-menu'), (box) => box !== null, 3000);
  const widths = async () => ({
    menu: (await onScreen(page, '.pet-menu'))?.width ?? null,
    character: (await onScreen(page, '.pet-button'))?.width ?? null,
  });
  const steps = [
    ['-', [MOD, 'alt'], 140, CHARACTER_WIDTH, '메뉴만 작게'],
    ['-', [MOD, 'alt'], 112, CHARACTER_WIDTH, '메뉴만 작게'],
    ['=', [MOD, 'alt'], 140, CHARACTER_WIDTH, '메뉴만 크게'],
    ['-', [MOD], 140, 80, 'Alt 없이는 캐릭터만 작게'],
    ['0', [MOD, 'alt'], MENU_WIDTH, 80, '메뉴만 원래 크기'],
    ['0', [MOD], MENU_WIDTH, CHARACTER_WIDTH, '캐릭터도 원래 크기'],
  ];
  for (const [keyCode, modifiers, menu, character, what] of steps) {
    await pressKey(keyCode, modifiers);
    const got = await until(widths, (value) => value.menu === menu && value.character === character, 1500);
    check(
      `메뉴 크기 조절 ${[...modifiers, keyCode].join('+')}: ${what}`,
      got.menu === menu && got.character === character,
      `메뉴 너비 ${got.menu}px (기대 ${menu}px), 캐릭터 너비 ${got.character}px (기대 ${character}px)`,
    );
  }
  await page.click('.pet-button');
  await until(() => onScreen(page, '.pet-menu'), (box) => box === null, 3000);
}

/** 캐릭터를 누른 채 옆으로 조금 움직였다가 뗀다(캐릭터 안에서). 평소에는 끌기이고, 고정한 동안에는 누른 것이다. */
async function slideOnCharacter(page) {
  const center = await page.evaluate(() => {
    const box = document.querySelector('.pet-button').getBoundingClientRect();
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  });
  await page.mouse.move(center.x - 12, center.y);
  await page.mouse.down();
  await page.mouse.move(center.x + 12, center.y, { steps: 4 });
  await page.mouse.up();
}

/** 메인 프로세스가 읽는 커서 자리를 바꾼다(실제 커서는 그대로 둔다). point가 없으면 되돌린다. */
const setCursor = (point) =>
  mainEval(`globalThis.__realCursorPoint ??= electron.screen.getCursorScreenPoint;
    electron.screen.getCursorScreenPoint = ${point ? `() => (${JSON.stringify(point)})` : 'globalThis.__realCursorPoint'};`);

/**
 * 끌기를 메인 프로세스까지 태운다: 끌기 시작 → 커서가 dx만큼 옆으로 → 놓기. 창은 커서가 움직인 만큼 따라간다.
 * (page.mouse는 실제 커서를 옮기지 않아 메인 프로세스의 끌기가 움직이지 않는다.)
 */
async function dragByCursor(page, dx) {
  const from = { x: 600, y: 600 };
  try {
    await setCursor(from);
    await page.evaluate(() => window.deeri.pet.dragStart());
    await wait(150);
    await setCursor({ x: from.x + dx, y: from.y });
    await page.evaluate(() => window.deeri.pet.dragMove());
    await wait(150);
    await page.evaluate(() => window.deeri.pet.dragEnd());
    await wait(300);
  } finally {
    await setCursor(null);
  }
  return (await windowState()).bounds;
}

/** 고정한 동안에는 끌기를 메인 프로세스가 받지 않아 창이 움직이지 않는다. 풀려 있으면 커서를 따라간다. */
async function checkDragMoves(page, label, moves) {
  const DX = -120;
  const rest = (await windowState()).bounds;
  const dragged = await dragByCursor(page, DX);
  const moved = { x: dragged.x - rest.x, y: dragged.y - rest.y };
  const expected = moves ? DX : 0;
  check(`${label}: 끌면 창이 ${moves ? '커서를 따라감' : '움직이지 않음'}`, moved.x === expected && moved.y === 0, `창이 움직인 만큼 ${moved.x},${moved.y} (기대 ${expected},0)`);
  if (!moves) return;
  const back = await dragByCursor(page, -DX);
  check(`${label}: 되끌면 제자리`, sameSpot(back, rest), `전 ${rest.x},${rest.y} 후 ${back.x},${back.y}`);
}

const readPins = (page) => page.evaluate(() => window.deeri.pet.pins());

/** Ctrl/Cmd + L 로 캐릭터를 고정한다: 누른 채 움직여도 끌리지 않고 메뉴가 열린다. 풀면 다시 끌기다. */
async function checkPin(page) {
  const menuOpen = () => page.evaluate(() => document.querySelector('.pet-menu') !== null);
  const pinned = async () => (await readPins(page)).character;
  const noBubble = () => page.evaluate(() => document.querySelector('.pet-bubble') === null);

  await slideOnCharacter(page);
  await wait(400);
  check('고정 전: 누른 채 움직이면 끌기라 메뉴가 열리지 않음', (await menuOpen()) === false);
  await checkDragMoves(page, '고정 전', true);

  await pressKey('l', [OTHER_MOD]);
  await pressKey('l', [OTHER_MOD, 'alt']);
  await pressKey('l', []);
  await pressKey('l', ['alt']);
  await pressKey('l', [MOD, 'shift']);
  await wait(300);
  const untouched = await readPins(page);
  check('고정: 다른 보조 키, 보조 키 없이, Shift와 함께는 무시', untouched.character === false && untouched.menu === false, `고정 ${JSON.stringify(untouched)}`);

  await pressKey('l', [MOD]);
  check(`고정 ${MOD}+l: 자리를 고정함`, (await until(pinned, (value) => value === true, 1500)) === true);
  check('고정: 캐릭터만 고정하고 메뉴는 그대로', (await readPins(page)).menu === false);
  await wait(400);
  check('고정: 말풍선 없이 바뀜', (await noBubble()) === true);

  await checkDragMoves(page, '고정 중', false);
  await slideOnCharacter(page);
  check('고정 중: 누른 채 움직여도 끌리지 않고 메뉴가 열림', (await until(menuOpen, (open) => open === true, 1500)) === true);
  await page.click('.pet-button');
  await until(menuOpen, (open) => open === false, 3000);

  await pressKey('l', [MOD]);
  check(`고정 ${MOD}+l: 다시 누르면 풀림`, (await until(pinned, (value) => value === false, 1500)) === false);
  await wait(400);
  check('고정을 풀 때: 말풍선 없이 바뀜', (await noBubble()) === true);
  await slideOnCharacter(page);
  await wait(400);
  check('고정을 풀면: 누른 채 움직이면 다시 끌기라 메뉴가 열리지 않음', (await menuOpen()) === false);
  await checkDragMoves(page, '고정을 풀면', true);
}

/**
 * Ctrl/Cmd + Alt + L 로 메뉴를 고정한다: 펼친 채로 두어, 캐릭터를 눌러도 Esc를 눌러도 접히지 않는다. 풀면 평소처럼 닫힌다.
 * 칩으로 패널을 열어도 접히지 않는다(평소에는 접혔다가 패널을 닫으면 다시 펼쳐진다). 캐릭터는 고정하지 않는다: 메뉴를 고정한 채로도 끌린다.
 */
async function checkMenuPin({ page, browser }) {
  const menuOpen = () => page.evaluate(() => document.querySelector('.pet-menu') !== null);
  const stays = async () => {
    await wait(500);
    return menuOpen();
  };
  const rest = (await windowState()).bounds;

  // 평소: Esc로 닫힌다. (아래의 "고정하면 Esc로도 안 닫힘"이 헛되이 통과하지 않게 먼저 본다)
  await page.click('.pet-button');
  await until(menuOpen, (open) => open === true, 3000);
  await pressKey('Escape', []);
  check('메뉴 고정 전: Esc로 메뉴가 닫힘', (await until(menuOpen, (open) => open === false, 1500)) === false);

  await pressKey('l', [MOD, 'alt']);
  const pinned = await until(() => readPins(page), (pins) => pins.menu === true, 1500);
  check(`메뉴 고정 ${MOD}+alt+l: 메뉴를 고정함`, pinned.menu === true && pinned.character === false, `고정 ${JSON.stringify(pinned)}`);
  check('메뉴 고정: 닫혀 있던 메뉴가 펼쳐짐', (await until(menuOpen, (open) => open === true, 3000)) === true);
  const remembered = await until(() => readPins(page), (pins) => pins.menuLevel !== null, 1500);
  check('메뉴 고정: 보고 있는 단계를 기억함', remembered.menuLevel === 'main', `단계 ${remembered.menuLevel}`);

  await page.click('.pet-button');
  check('메뉴 고정 중: 캐릭터를 눌러도 접히지 않음', (await stays()) === true);
  await pressKey('Escape', []);
  check('메뉴 고정 중: Esc를 눌러도 접히지 않음', (await stays()) === true);
  await checkDragMoves(page, '메뉴 고정 중', true);

  // 로그인 칩으로 패널을 연다: 고정한 메뉴는 패널이 떠 있는 동안에도, 닫힌 뒤에도 펼쳐져 있다.
  const panelShown = () =>
    mainEval(`return electron.BrowserWindow.getAllWindows().some((w) => w.webContents.getURL().includes('/panel/') && w.isVisible());`);
  const chipClicked = await page.evaluate(() => {
    const chip = [...document.querySelectorAll('.pet-chip')].find((candidate) => candidate.textContent.includes('로그인'));
    chip?.click();
    return chip !== undefined;
  });
  // 패널은 처음 열 때 만들어진다. 보통 0.5초 안에 뜨지만 이 확인 환경에서는 가끔 7초쯤 걸린다: 넉넉히 기다린다.
  const shown = chipClicked && (await until(panelShown, (value) => value === true, 20_000)) === true;
  check('메뉴 고정 중: 칩으로 패널이 열림', shown, `칩 ${chipClicked} 패널 ${shown}`);
  check('메뉴 고정 중: 패널을 열어도 접히지 않음', (await stays()) === true);
  const panelPage = (await browser.pages()).find((candidate) => candidate.url().includes('/panel/'));
  await panelPage?.evaluate(() => window.deeri.panel.close());
  const hidden = (await until(panelShown, (value) => value === false, 5000)) === false;
  check('메뉴 고정 중: 패널을 닫아도 펼쳐진 채로', hidden && (await stays()) === true, `패널 닫힘 ${hidden}`);

  // 숨기기를 고르면 펫이 숨으면서 메뉴도 닫힌다. 다시 나오면(앱을 다시 연 신호를 직접 넣는다) 고정한 메뉴는 스스로 펼쳐진다.
  await page.evaluate(() => {
    [...document.querySelectorAll('.pet-chip')].find((candidate) => candidate.textContent.includes('숨기기'))?.click();
  });
  const asleep = await until(async () => (await windowState()).visible, (visible) => visible === false, 5000);
  check('메뉴 고정 중: 숨기기를 고르면 캐릭터가 숨음', asleep === false);
  await mainEval(`electron.app.emit('activate', {}, false);`);
  const woke = await until(async () => (await windowState()).visible, (visible) => visible === true, 5000);
  const reopened = await until(menuOpen, (open) => open === true, 8000);
  const still = await readPins(page);
  check('메뉴 고정 중: 다시 나오면 메뉴가 스스로 펼쳐짐', woke === true && reopened === true && still.menu === true && still.menuLevel === 'main', `보임 ${woke} 메뉴 ${reopened} 고정 ${JSON.stringify(still)}`);
  await wait(800);

  await pressKey('l', [MOD, 'alt']);
  const freed = await until(() => readPins(page), (pins) => pins.menu === false, 1500);
  check(`메뉴 고정 ${MOD}+alt+l: 다시 누르면 풀림`, freed.menu === false && freed.menuLevel === null, `고정 ${JSON.stringify(freed)}`);
  check('메뉴 고정을 풀면: 메뉴는 열린 채로 남음', (await stays()) === true);
  await page.click('.pet-button');
  check('메뉴 고정을 풀면: 캐릭터를 눌러 닫힘', (await until(menuOpen, (open) => open === false, 3000)) === false);
  const after = await until(async () => (await windowState()).bounds, (bounds) => sameSpot(bounds, rest), 3000);
  check('메뉴 고정을 풀고 닫으면: 창이 제자리로', sameSpot(after, rest), `전 ${rest.x},${rest.y} 후 ${after.x},${after.y}`);
}

/** Ctrl/Cmd + U 로 고정을 모두 푼다: 캐릭터는 다시 끌리고, 메뉴는 열린 채로 남아 평소처럼 닫힌다. */
async function checkUnpinAll(page) {
  const menuOpen = () => page.evaluate(() => document.querySelector('.pet-menu') !== null);
  const rest = (await windowState()).bounds;
  await pressKey('l', [MOD]);
  await pressKey('l', [MOD, 'alt']);
  const both = await until(() => readPins(page), (pins) => pins.character && pins.menu, 1500);
  check('모두 풀기 전: 캐릭터와 메뉴를 둘 다 고정함', both.character === true && both.menu === true, `고정 ${JSON.stringify(both)}`);
  await until(menuOpen, (open) => open === true, 3000);

  await pressKey('u', [OTHER_MOD]);
  await pressKey('u', [MOD, 'alt']);
  await pressKey('u', [MOD, 'shift']);
  await pressKey('u', []);
  await wait(300);
  const kept = await readPins(page);
  check('모두 풀기: 다른 보조 키, Alt나 Shift와 함께, 보조 키 없이는 무시', kept.character === true && kept.menu === true, `고정 ${JSON.stringify(kept)}`);

  await pressKey('u', [MOD]);
  const freed = await until(() => readPins(page), (pins) => !pins.character && !pins.menu, 1500);
  check(`모두 풀기 ${MOD}+u: 캐릭터와 메뉴 고정이 함께 풀림`, freed.character === false && freed.menu === false && freed.menuLevel === null, `고정 ${JSON.stringify(freed)}`);
  await wait(500);
  check('모두 풀면: 메뉴는 열린 채로 남음', (await menuOpen()) === true);
  await checkDragMoves(page, '모두 풀면', true);
  await pressKey('u', [MOD]);
  await wait(300);
  const again = await readPins(page);
  check(`모두 풀기 ${MOD}+u: 풀린 채로 또 눌러도 그대로`, again.character === false && again.menu === false, `고정 ${JSON.stringify(again)}`);
  await page.click('.pet-button');
  check('모두 풀면: 캐릭터를 눌러 메뉴가 닫힘', (await until(menuOpen, (open) => open === false, 3000)) === false);
  const after = await until(async () => (await windowState()).bounds, (bounds) => sameSpot(bounds, rest), 3000);
  check('모두 풀고 닫으면: 창이 제자리로', sameSpot(after, rest), `전 ${rest.x},${rest.y} 후 ${after.x},${after.y}`);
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
    await checkMenuZoomKeys(app.page);
    await checkPin(app.page);
    await checkMenuPin(app);
    await checkUnpinAll(app.page);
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
    // 캐릭터만 줄였다: 메뉴는 원래 크기 그대로 아래로 펼쳐진다.
    await checkMenu(app.page, '맨 위(작게)', 'down');
    for (let step = 0; step < 3; step += 1) await pressKey('-', [MOD, 'alt']);
    await checkMenu(app.page, '맨 위(메뉴도 작게)', 'down');
  } finally {
    await app.stop();
  }
}

/**
 * 지난번에 남긴 설정으로 켠다: 고정해 둔 자리는 고정된 채로, 고정해 둔 메뉴는 펼쳐진 채로 시작한다.
 * 기억한 단계(팀)는 로그인 전이라 볼 수 없다: 처음 메뉴를 보여 주되 기억은 지우지 않는다.
 * 예전 버전이 남긴 크기 하나는 캐릭터와 메뉴 모두의 크기로 읽는다.
 */
async function sceneRemembered() {
  const savedPins = { character: true, menu: true, menuLevel: 'team' };
  const app = await launch('remembered', null, { 'pet-pin.json': savedPins, 'pet-zoom.json': { zoom: 4 } });
  try {
    const { page } = app;
    const pinned = (await readPins(page)).character;
    const marked = await until(() => page.evaluate(() => document.querySelector('.pet-stage').hasAttribute('data-pinned')), (value) => value === true, 1500);
    check('다시 켬: 고정해 둔 자리는 고정된 채로 시작', pinned === true && marked === true, `고정 ${pinned} 표시 ${marked}`);
    await checkDragMoves(page, '다시 켬(고정)', false);

    const character = await onScreen(page, '.pet-button');
    const menu = await until(() => onScreen(page, '.pet-menu'), (box) => box !== null, 3000);
    check('다시 켬: 고정해 둔 메뉴는 누르지 않아도 펼쳐진 채로 시작', menu !== null);
    await wait(500);
    const kept = await readPins(page);
    check('다시 켬: 지금 볼 수 없는 단계도 기억에서 지우지 않음', kept.menu === true && kept.menuLevel === 'team', `고정 ${JSON.stringify(kept)}`);
    check('다시 켬: 예전 크기 하나는 캐릭터와 메뉴 모두의 크기', character?.width === 64 && menu?.width === 112, `캐릭터 너비 ${character?.width}px (기대 64px), 메뉴 너비 ${menu?.width}px (기대 112px)`);
  } finally {
    await app.stop();
  }
}

mkdirSync(out, { recursive: true });
try {
  await sceneDefault();
  await sceneTop();
  await sceneRemembered();
} catch (error) {
  record('FAIL', '확인을 끝까지 하지 못함', error instanceof Error ? (error.stack ?? error.message) : String(error));
}
writeFileSync(join(out, 'check-pet.txt'), `${results.map((entry) => `${entry.state}\t${entry.name}\t${entry.detail}`).join('\n')}\n`);
const failed = results.filter((entry) => entry.state === 'FAIL').length;
process.stdout.write(`[check-pet] ${failed === 0 ? '통과' : `실패 ${failed}건`} (확인 ${results.length}건, 건너뜀 ${results.filter((entry) => entry.state === 'skip').length}건)\n`);
process.exit(failed === 0 ? 0 : 1);
