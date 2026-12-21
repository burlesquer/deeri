import { BrowserWindow, screen, type Display } from 'electron';
import { IPC } from '../../common/ipc';
import { petPinsAfterKey, samePetPins, withMenuLevel, type PetPins } from '../../common/pet-pin';
import type { PetVisibility } from '../../common/pet-visibility';
import {
  DEFAULT_PET_ZOOMS,
  petScaleOf,
  petZoomCommand,
  petZoomFromFactor,
  stepPetZooms,
  type PetScale,
  type PetZooms,
} from '../../common/pet-zoom';
import {
  bodyPositionOf,
  bubbleSide as bubbleSideOf,
  clipPetWindow,
  keepRectOf,
  PET_WINDOW_SIZE,
  placeMenu,
  settlePet,
  type BubbleSide,
  type MenuSide,
} from '../../common/pet-layout';
import type { Point, Rect } from './geometry';
import { APP_ICON_PATH, APP_NAME } from '../app-identity';
import { logError } from '../log';
import { loadRenderer, PRELOAD_PATH } from './load';
import { fallbackMs, INITIAL_PET_VISIBILITY, reducePet, type PetEvent } from './pet-phase';
import { dragPetWindow, isPetWindowResized, resolvePetWindow } from './pet-position';
import type { PetPinStore } from './pet-pin-store';
import type { PetZoomStore } from './pet-zoom-store';
import type { PositionStore } from './position-store';
import { secureWebPreferences } from './security';

/** 펫 창이 준비됐다고 알리지 않아도, 로드가 끝나고 이만큼 지나면 펫을 보인다. */
const LAUNCH_FALLBACK_MS = 3000;
/** 브라우저 배율이 1에서 이만큼 벗어나 있으면 누가 바꿔 둔 것으로 본다. */
const BROWSER_ZOOM_EPSILON = 0.01;
/** Windows가 창의 자리나 앞뒤 순서를 바꾼 뒤 그 창에 보내는 메시지 */
const WM_WINDOWPOSCHANGED = 0x0047;

export interface PetWindow {
  readonly window: BrowserWindow;
  /** 깨어나 나타나는 전환을 시작한다. 이미 보이면 아무 일도 없다. */
  requestShow(): void;
  /** 잠들어 사라지는 전환을 시작한다. 창은 전환이 끝난 뒤에 숨겨진다. */
  requestHide(): void;
  /** 펫 창이 그려졌다: 앱을 켠 뒤 처음이면 나타나는 전환을 시작하고, 지금 상태를 돌려준다. */
  ready(): PetVisibility;
  /** 펫 창이 전환 애니메이션을 끝냈다고 알렸다. */
  animationDone(seq: number): void;
  visibility(): PetVisibility;
  /** 말풍선이 캐릭터의 어느 쪽에 뜰지: 창이 있는 디스플레이의 작업 영역에서 오른쪽에 자리가 없으면 왼쪽 */
  bubbleSide(): BubbleSide;
  /** 캐릭터가 말풍선으로 말하게 한다(패널의 꺼진 버튼을 눌렀을 때). */
  tell(text: string): void;
  /**
   * 메뉴를 펼친다(칩 개수). 펼칠 쪽을 돌려준다: 위에 자리가 있으면 위, 없으면 아래.
   * 위아래 모두 모자라면 메뉴가 열려 있는 동안만 창을 비켜 준다. 열려 있는 동안 칩 개수가 달라지면 다시 부른다.
   */
  openMenu(chips: number): MenuSide;
  /** 메뉴를 닫았다: 비켜 있던 창을 쉬는 자리로 돌려놓는다. */
  closeMenu(): void;
  /** 캐릭터와 메뉴의 크기 단계(common/pet-zoom.ts). 펫 창에서 Ctrl/Cmd + '-' / '=' / '0' 으로 캐릭터를, Alt(맥은 Option)를 더해 메뉴를 바꾼다. */
  zoom(): PetZooms;
  /** 무엇을 고정했는지(common/pet-pin.ts). 펫 창에서 Ctrl/Cmd + L 로 캐릭터를, Alt(맥은 Option)를 더해 메뉴를 고정하고, Ctrl/Cmd + U 로 모두 푼다. */
  pins(): PetPins;
  /** 고정한 메뉴가 보고 있는 단계를 기억한다. 메뉴를 고정하지 않았으면 아무 일도 없다. */
  rememberMenuLevel(level: string): void;
  /** 창의 왼쪽·위가 잘려 나간 만큼. 펫 창은 그만큼 캐릭터를 당겨 그린다. */
  cut(): Point;
  /** true면 마우스를 받고, false면 투명 영역처럼 뒤 창으로 통과시킨다. */
  setInteractive(interactive: boolean): void;
  dragStart(): void;
  dragMove(): void;
  dragEnd(): void;
  /** 앱 종료 시 닫기를 숨김으로 바꾸지 않도록 한다. */
  allowClose(): void;
}

interface DragState {
  cursor: Point;
  origin: Point;
}

/** 열려 있는 메뉴: 칩 개수와 펼쳐진 쪽 */
interface OpenMenu {
  chips: number;
  side: MenuSide;
}

/**
 * 화면 안에 가두는 것은 캐릭터뿐이다(common/pet-layout.ts). 창은 캐릭터의 위아래로 메뉴 자리, 양옆으로 말풍선 자리만큼
 * 더 크고, 그 자리는 투명하고 마우스가 통과하므로 화면 가장자리 밖으로 나가도 된다.
 * 저장하는 위치는 예전과 같은 기준(몸통 상자)이어서, 예전 버전이 저장한 위치에서도 캐릭터는 화면의 같은 자리에 나타난다.
 */
function initialPosition(store: PositionStore, scale: PetScale): Point {
  const workAreas = screen.getAllDisplays().map((display) => display.workArea);
  return resolvePetWindow(store.load(), scale, workAreas, screen.getPrimaryDisplay().workArea);
}

export function createPetWindow(
  store: PositionStore,
  onVisibility: (visibility: PetVisibility) => void,
  zoomStore: PetZoomStore,
  pinStore: PetPinStore,
): PetWindow {
  /** 고른 크기 단계(캐릭터, 메뉴). 고른 적이 없으면 null(처음 크기) */
  let zooms: PetZooms | null = zoomStore.load();
  const currentZooms = (): PetZooms => zooms ?? DEFAULT_PET_ZOOMS;
  const scale = (): PetScale => petScaleOf(currentZooms());
  /** 캐릭터가 쉬는 자리(창의 위치). 메뉴가 열려 있는 동안 창이 비켜 있어도 이 값은 그대로다. */
  let rest = initialPosition(store, scale());
  let menu: OpenMenu | null = null;
  /** 무엇을 고정했는지. 캐릭터를 고정한 동안에는 끌기를 받지 않는다. 고정한 메뉴를 펼쳐 두는 일은 펫 창이 한다. */
  let pins = pinStore.load();

  const window = new BrowserWindow({
    ...PET_WINDOW_SIZE,
    ...rest,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    // 창은 캐릭터의 위아래로 메뉴 자리를 두어 화면보다 클 수 있다. macOS는 이 설정이 없으면 창을 화면 안으로 줄이거나 당긴다.
    enableLargerThanScreen: true,
    hasShadow: false,
    roundedCorners: false,
    title: APP_NAME,
    icon: APP_ICON_PATH,
    webPreferences: secureWebPreferences(PRELOAD_PATH),
  });
  let drag: DragState | null = null;
  let closable = false;
  let visibility = INITIAL_PET_VISIBILITY;
  let launched = false;
  let fallback: NodeJS.Timeout | null = null;

  const setInteractive = (interactive: boolean): void => {
    if (window.isDestroyed()) return;
    // 숨겨졌거나 전환 중인 펫은 렌더러가 무엇을 요청하든 마우스를 받지 않는다.
    const accept = interactive && visibility.phase === 'visible';
    window.setIgnoreMouseEvents(!accept, { forward: true });
  };

  const dispatch = (event: PetEvent): void => {
    const { state, effects } = reducePet(visibility, event);
    if (state === visibility) return;
    visibility = state;
    if (fallback) clearTimeout(fallback);
    fallback = null;
    if (window.isDestroyed()) return;
    if (state.phase !== 'visible') {
      drag = null;
      setInteractive(false);
      // 펫 창이 메뉴를 닫았다고 알리지 않아도, 비켜 있던 창은 쉬는 자리로 돌려놓는다.
      if (menu) {
        menu = null;
        arrange();
      }
    }
    // 창을 보이기 전에 알려, 나타날 때 캐릭터가 투명한 상태에서 시작하게 한다.
    window.webContents.send(IPC.petVisibility, state);
    for (const effect of effects) {
      if (effect === 'show-window') window.showInactive();
      if (effect === 'hide-window') window.hide();
      if (effect === 'await-animation') {
        // 렌더러가 끝을 알리지 않아도(멈췄거나 다시 로드 중이어도) 창이 어중간하게 남지 않게 한다.
        fallback = setTimeout(() => dispatch({ type: 'done', seq: state.seq }), fallbackMs(state.phase));
      }
    }
    onVisibility(state);
  };

  const launch = (): void => {
    if (launched) return;
    launched = true;
    dispatch({ type: 'show' });
  };

  /** 캐릭터가 있는 디스플레이 */
  const displayOf = (position: Point): Display => screen.getDisplayMatching(keepRectOf(position, scale()));
  /** 캐릭터가 있는 디스플레이의 작업 영역 */
  const workAreaOf = (position: Point): Rect => displayOf(position).workArea;

  /**
   * 창은 캐릭터보다 훨씬 커서, 디스플레이가 만나는 곳에서는 옆 디스플레이에 더 많이 걸칠 수 있다.
   * - macOS는 여러 디스플레이에 걸친 창을 한 디스플레이에만 그린다: 캐릭터가 사라진다.
   * - Windows는 창이 더 많이 걸친 디스플레이의 배율로 자리를 환산한다: 배율이 다른 디스플레이가 붙어 있으면
   *   캐릭터가 계산한 자리에 놓이지 않아 화면 구석까지 가지 못한다.
   * 그래서 디스플레이가 여러 대면 창을 캐릭터가 있는 디스플레이 안으로 잘라 띄운다(clipPetWindow).
   * 한 대뿐이면 걸칠 곳이 없으므로 온전한 창을 그대로 쓴다.
   */
  const clipAreaOf = (position: Point): Rect | null =>
    screen.getAllDisplays().length > 1 ? displayOf(position).bounds : null;

  /** 지금 창의 왼쪽·위가 잘려 나간 만큼. 아래의 "창의 위치"는 모두 잘리기 전(온전한 창)의 왼쪽 위다. */
  let cut: Point = { x: 0, y: 0 };

  // 크기를 함께 지정해야 배율이 100%가 아닌 화면에서 끌 때 창이 커지지 않는다.
  const moveTo = (position: Point): void => {
    const frame = clipPetWindow(position, clipAreaOf(position));
    if (frame.cut.x !== cut.x || frame.cut.y !== cut.y) {
      cut = frame.cut;
      // 창을 옮기기 전에 알려, 잘린 만큼 밀린 캐릭터가 엉뚱한 자리에 그려지는 시간을 줄인다.
      window.webContents.send(IPC.petCutChanged, cut);
    }
    window.setBounds(frame.bounds);
  };

  /**
   * 온전한 창이었다면 있을 자리. 운영체제가 창을 옮겼을 수 있어 실제 창에서 읽는다.
   * 펫 창은 cut만큼 캐릭터를 당겨 그리고 있으므로, 창이 어디로 옮겨졌든 실제 창에서 cut을 뺀 곳이 캐릭터가 보이는 자리와 맞는다.
   */
  const windowPosition = (): Point => {
    const bounds = window.getBounds();
    return { x: bounds.x - cut.x, y: bounds.y - cut.y };
  };

  // 창은 화면보다 클 수 있다. 만들 때는 화면 높이로 줄어들 수 있어, 크기를 한 번 더 지정한다.
  moveTo(rest);
  // 그래도 운영체제가 창을 줄였다면 캐릭터와 메뉴의 자리가 계산과 어긋난다: 원인을 찾을 수 있게 남긴다.
  const created = window.getBounds();
  const requested = clipPetWindow(rest, clipAreaOf(rest)).bounds;
  if (isPetWindowResized(created, requested)) {
    logError(
      'pet-window',
      new Error(`펫 창 크기가 요청과 다릅니다: ${created.width}x${created.height} (요청 ${requested.width}x${requested.height})`),
    );
  }

  /** 끄는 동안에도 쉴 수 있는 자리까지만 따라간다: 놓는 순간 캐릭터가 튕겨 돌아오지 않는다. 화면 사이는 그대로 넘어간다. */
  const followCursor = (): void => {
    if (!drag || window.isDestroyed()) return;
    const cursor = screen.getCursorScreenPoint();
    const target = { x: drag.origin.x + cursor.x - drag.cursor.x, y: drag.origin.y + cursor.y - drag.cursor.y };
    const workAreas = screen.getAllDisplays().map((display) => display.workArea);
    moveTo(dragPetWindow(target, scale(), workAreas, workAreaOf(target)));
  };

  const currentSide = (): BubbleSide => {
    if (window.isDestroyed()) return 'right';
    const at = windowPosition();
    return bubbleSideOf({ ...at, ...PET_WINDOW_SIZE }, workAreaOf(at));
  };

  let lastSide: BubbleSide | null = null;
  /** 말풍선 쪽이 달라졌으면 펫 창에 알린다. (끌어다 놓은 뒤, 화면 구성이 바뀐 뒤) */
  const announceSide = (): void => {
    if (window.isDestroyed()) return;
    const side = currentSide();
    if (side === lastSide) return;
    lastSide = side;
    window.webContents.send(IPC.petBubbleSideChanged, side);
  };

  /**
   * 창을 있어야 할 자리에 둔다: 메뉴가 열려 있으면 메뉴가 들어가는 자리(쉬는 자리에서 비켜야 하면 비킨 자리), 아니면 쉬는 자리.
   * 열려 있는 메뉴가 펼쳐질 쪽이 달라졌으면 펫 창에 알린다.
   */
  const arrange = (): void => {
    if (window.isDestroyed()) return;
    if (!menu) {
      moveTo(rest);
    } else {
      const placed = placeMenu(rest, scale(), menu.chips, workAreaOf(rest), menu.side);
      moveTo(placed.window);
      if (placed.side !== menu.side) {
        menu = { ...menu, side: placed.side };
        window.webContents.send(IPC.petMenuSideChanged, placed.side);
      }
    }
    announceSide();
  };

  /** 캐릭터를 작업 영역 안으로 들여놓고 그 자리를 쉬는 자리로 삼는다. */
  const settle = (position: Point): void => {
    rest = settlePet(position, scale(), workAreaOf(position));
    arrange();
  };

  const setZooms = (next: PetZooms): void => {
    const current = currentZooms();
    if (next.character === current.character && next.menu === current.menu) return;
    zooms = next;
    zoomStore.save(next);
    if (window.isDestroyed()) return;
    window.webContents.send(IPC.petZoomChanged, next);
    // 캐릭터와 메뉴는 발을 기준으로 커지고 줄어든다: 커져서 화면 밖으로 나가면 들여놓고, 열려 있는 메뉴의 자리도 다시 잡는다.
    if (drag) return;
    settle(rest);
    store.save(bodyPositionOf(rest));
  };

  /** 끌던 캐릭터를 놓는다. */
  const endDrag = (): void => {
    if (!drag) return;
    // 렌더러는 프레임당 한 번만 이동을 요청하므로, 놓는 순간의 커서 위치를 한 번 더 반영한다.
    followCursor();
    drag = null;
    // 화면 안에 가두는 것은 캐릭터와 메뉴의 폭뿐이다. 놓은 자리가 쉬는 자리가 되고, 메뉴가 열려 있으면 그 자리에서 다시 펼친다.
    settle(windowPosition());
    store.save(bodyPositionOf(rest));
  };

  const setPins = (next: PetPins): void => {
    if (samePetPins(next, pins)) return;
    const characterPinned = next.character && !pins.character;
    pins = next;
    pinStore.save(next);
    if (window.isDestroyed()) return;
    window.webContents.send(IPC.petPinChanged, next);
    // 끄는 중에 캐릭터를 고정했으면 그 자리에 놓은 것으로 친다.
    if (characterPinned) endDrag();
  };

  // 작업 표시줄이 옮겨지거나 모니터가 바뀌면 자리가 달라질 수 있다. 운영체제가 창을 옮겼을 수 있으므로 창이 있는 곳에서 다시 잡는다.
  const onDisplayChange = (): void => {
    if (window.isDestroyed() || drag) return;
    settle(menu ? rest : windowPosition());
  };
  screen.on('display-metrics-changed', onDisplayChange);
  screen.on('display-added', onDisplayChange);
  screen.on('display-removed', onDisplayChange);
  // Windows에서는 캐릭터를 누른 직후 화면을 캡처하면(Win+Shift+S) 캡처가 닫힐 때 "항상 위"가 풀려 캐릭터가 다른 창 뒤에 묻힌다.
  // 밖에서 풀면 Electron의 always-on-top-changed는 오지 않는다. 앞뒤 순서가 바뀌었다는 메시지를 받아 풀렸으면 다시 건다.
  let topLossLogged = false;
  const keepOnTop = (): void => {
    if (window.isDestroyed() || !window.isVisible() || window.isAlwaysOnTop()) return;
    if (!topLossLogged) {
      topLossLogged = true;
      logError('pet-window', new Error('펫 창의 "항상 위"가 풀려 다시 겁니다'));
    }
    window.setAlwaysOnTop(true);
  };
  if (process.platform === 'win32') {
    // 메시지를 처리하는 도중에 순서를 또 바꾸지 않도록, 처리가 끝난 뒤에 건다.
    window.hookWindowMessage(WM_WINDOWPOSCHANGED, () => {
      if (!window.isAlwaysOnTop()) setImmediate(keepOnTop);
    });
  }
  window.once('closed', () => {
    screen.off('display-metrics-changed', onDisplayChange);
    screen.off('display-added', onDisplayChange);
    screen.off('display-removed', onDisplayChange);
  });

  setInteractive(false);
  // Alt+F4 등으로 닫아도 창을 없애지 않는다. 다시 보이기는 트레이에서 한다.
  window.on('close', (event) => {
    if (closable) return;
    event.preventDefault();
    dispatch({ type: 'force-hidden' });
  });
  // Windows 종료/로그오프는 before-quit 없이 오므로 여기서 닫기를 허용한다.
  window.on('session-end', () => {
    closable = true;
  });
  // 렌더러가 다시 로드되면 마우스 통과 상태로 되돌려, 창이 마우스를 붙잡은 채 남지 않게 한다.
  window.webContents.on('did-start-loading', () => {
    drag = null;
    setInteractive(false);
    // 다시 그려지는 펫 창은 메뉴가 닫힌 채로 시작한다.
    menu = null;
    arrange();
  });
  // 펫 창의 단축키: 고정과 크기 조절. 창 안의 키 처리나 기본 메뉴의 확대/축소(브라우저 배율)보다 먼저 받아, 그쪽으로는 넘기지 않는다.
  // 브라우저 배율은 한 단계가 정수배가 아니라 그림이 뭉개지고, 처음 크기보다 키울 수도 있다.
  window.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    const nextPins = petPinsAfterKey(pins, input, process.platform);
    if (nextPins) {
      event.preventDefault();
      // 누르고 있어도 한 번만 바꾼다. 숨겨졌거나 전환 중인 펫은 바꾸지 않는다: 보이지 않는 채로 바뀌면 알 길이 없다.
      if (!input.isAutoRepeat && visibility.phase === 'visible') setPins(nextPins);
      return;
    }
    const command = petZoomCommand(input, process.platform);
    if (!command) return;
    event.preventDefault();
    setZooms(stepPetZooms(currentZooms(), command));
  });
  // 크기 조절이 없던 버전에서 브라우저 배율로 줄여 둔 사람: 그 크기를 단계로 옮기고(고른 적이 없을 때만) 배율은 되돌린다.
  // 브라우저 배율은 캐릭터와 메뉴를 함께 줄였으므로 둘 다 같은 단계로 옮긴다.
  window.webContents.on('did-finish-load', () => {
    const factor = window.webContents.getZoomFactor();
    if (Math.abs(factor - 1) < BROWSER_ZOOM_EPSILON) return;
    if (zooms === null) {
      const step = petZoomFromFactor(factor);
      setZooms({ character: step, menu: step });
    }
    window.webContents.setZoomFactor(1);
  });
  // 앱을 켜면 항상 보이는 상태로 시작한다. 보통은 펫 창이 ready를 부를 때, 안 부르면 타이머로.
  window.webContents.once('did-finish-load', () => {
    setTimeout(launch, LAUNCH_FALLBACK_MS);
  });
  loadRenderer(window, 'pet');

  return {
    window,
    requestShow() {
      launched = true;
      dispatch({ type: 'show' });
    },
    requestHide: () => dispatch({ type: 'hide' }),
    ready() {
      launch();
      return visibility;
    },
    animationDone: (seq) => dispatch({ type: 'done', seq }),
    visibility: () => visibility,
    tell(text) {
      if (!window.isDestroyed()) window.webContents.send(IPC.petTold, text);
    },
    bubbleSide() {
      lastSide = currentSide();
      return lastSide;
    },
    openMenu(chips) {
      // 숨겨졌거나 전환 중인 펫은 메뉴를 펼치지 않는다: 보이지 않는 창을 옮기지 않는다.
      if (visibility.phase !== 'visible') return menu?.side ?? 'up';
      menu = { chips, side: menu?.side ?? 'up' };
      // 끄는 중에는 창이 커서를 따라간다: 놓을 때 자리를 잡는다.
      if (drag) return menu.side;
      const placed = placeMenu(rest, scale(), chips, workAreaOf(rest), menu.side);
      menu = { chips, side: placed.side };
      moveTo(placed.window);
      announceSide();
      return placed.side;
    },
    closeMenu() {
      if (!menu) return;
      menu = null;
      if (!drag) arrange();
    },
    zoom: currentZooms,
    pins: () => pins,
    rememberMenuLevel(level) {
      setPins(withMenuLevel(pins, level));
    },
    cut: () => cut,
    setInteractive,
    dragStart() {
      if (visibility.phase !== 'visible' || pins.character) return;
      drag = { cursor: screen.getCursorScreenPoint(), origin: windowPosition() };
    },
    dragMove: followCursor,
    dragEnd: endDrag,
    allowClose() {
      closable = true;
    },
  };
}
