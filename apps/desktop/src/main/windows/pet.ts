import { BrowserWindow, screen } from 'electron';
import { IPC } from '../../common/ipc';
import type { PetVisibility } from '../../common/pet-visibility';
import {
  bodyPositionOf,
  bodyRectOf,
  bubbleSide as bubbleSideOf,
  PET_BODY_SIZE,
  PET_WINDOW_SIZE,
  windowPositionOf,
  type BubbleSide,
} from '../../common/pet-layout';
import { clampToArea, resolvePosition, type Point, type Rect } from './geometry';
import { APP_ICON_PATH, APP_NAME } from '../app-identity';
import { loadRenderer, PRELOAD_PATH } from './load';
import { fallbackMs, INITIAL_PET_VISIBILITY, reducePet, type PetEvent } from './pet-phase';
import type { PositionStore } from './position-store';
import { secureWebPreferences } from './security';

/** 펫 창이 준비됐다고 알리지 않아도, 로드가 끝나고 이만큼 지나면 펫을 보인다. */
const LAUNCH_FALLBACK_MS = 3000;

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

/**
 * 저장하는 위치와 화면 안에 가두는 기준은 몸통 상자(캐릭터와 메뉴)다. 창은 그 양옆으로 말풍선 자리만큼 더 넓고,
 * 그 자리는 투명하고 마우스가 통과하므로 화면 가장자리 밖으로 나가도 된다.
 * 그래서 말풍선 자리가 생기기 전에 저장된 위치도 그대로 쓰이고, 캐릭터는 화면의 같은 자리에 나타난다.
 */
function initialPosition(store: PositionStore): Point {
  const workAreas = screen.getAllDisplays().map((display) => display.workArea);
  const body = resolvePosition(store.load(), PET_BODY_SIZE, workAreas, screen.getPrimaryDisplay().workArea);
  return windowPositionOf(body);
}

export function createPetWindow(
  store: PositionStore,
  onVisibility: (visibility: PetVisibility) => void = () => undefined,
): PetWindow {
  const window = new BrowserWindow({
    ...PET_WINDOW_SIZE,
    ...initialPosition(store),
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

  // 크기를 함께 지정해야 배율이 100%가 아닌 화면에서 끌 때 창이 커지지 않는다.
  const moveTo = (position: Point): void =>
    window.setBounds({ ...PET_WINDOW_SIZE, x: Math.round(position.x), y: Math.round(position.y) });

  const followCursor = (): void => {
    if (!drag || window.isDestroyed()) return;
    const cursor = screen.getCursorScreenPoint();
    moveTo({
      x: drag.origin.x + cursor.x - drag.cursor.x,
      y: drag.origin.y + cursor.y - drag.cursor.y,
    });
  };

  /** 몸통 상자가 있는 디스플레이의 작업 영역 */
  const workAreaOf = (bounds: Point): Rect => screen.getDisplayMatching(bodyRectOf(bounds)).workArea;

  const currentSide = (): BubbleSide => {
    if (window.isDestroyed()) return 'right';
    const bounds = window.getBounds();
    return bubbleSideOf(bounds, workAreaOf(bounds));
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
  // 작업 표시줄이 옮겨지거나 모니터가 바뀌면 자리가 달라질 수 있다.
  screen.on('display-metrics-changed', announceSide);
  screen.on('display-added', announceSide);
  screen.on('display-removed', announceSide);
  window.once('closed', () => {
    screen.off('display-metrics-changed', announceSide);
    screen.off('display-added', announceSide);
    screen.off('display-removed', announceSide);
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
    bubbleSide() {
      lastSide = currentSide();
      return lastSide;
    },
    setInteractive,
    dragStart() {
      if (visibility.phase !== 'visible') return;
      const [x = 0, y = 0] = window.getPosition();
      drag = { cursor: screen.getCursorScreenPoint(), origin: { x, y } };
    },
    dragMove: followCursor,
    dragEnd() {
      if (!drag) return;
      // 렌더러는 프레임당 한 번만 이동을 요청하므로, 놓는 순간의 커서 위치를 한 번 더 반영한다.
      followCursor();
      drag = null;
      // 화면 안에 가두는 것은 몸통 상자다. 양옆의 말풍선 자리는 가장자리 밖으로 나가도 된다.
      const bounds = window.getBounds();
      const settled = clampToArea(bodyPositionOf(bounds), PET_BODY_SIZE, workAreaOf(bounds));
      moveTo(windowPositionOf(settled));
      store.save(settled);
      // 놓은 자리에 따라 말풍선 쪽을 다시 정한다.
      announceSide();
    },
    allowClose() {
      closable = true;
    },
  };
}
