import { BrowserWindow, screen } from 'electron';
import { IPC } from '../../common/ipc';
import type { PanelViewerInput } from '../../common/payloads';
import type { PanelLocation, PanelRoute } from '../../common/routes';
import { APP_ICON_PATH, APP_NAME } from '../app-identity';
import { fitPanelBounds, viewerBounds, type Rect } from './geometry';
import { loadRenderer, PRELOAD_PATH } from './load';
import { NO_FIT_HOLD, reduceFitHold, type FitHold, type FitHoldEvent } from './panel-fit-hold';
import { secureWebPreferences } from './security';

const PANEL_WINDOW_SIZE = { width: 460, height: 660 };
/**
 * 내용에 맞춘 창 높이의 범위.
 * 최소값은 확인 창(관리자 양도)이 잘리지 않는 높이, 최대값은 가장 긴 화면(캐릭터 고르기)이 스크롤 없이 들어가는 높이다.
 * 작업 영역이 더 낮으면 그 높이까지만 커지고 본문이 스크롤된다.
 */
const PANEL_HEIGHT_LIMITS = { min: 320, max: 800 };
/** 캡처(가로 1920px 전체 화면)를 크게 볼 때의 창 크기. 작업 영역이 더 작으면 거기에 맞춘다. */
const PANEL_VIEWER_SIZE = { width: 1040, height: 900 };
/** 렌더러가 높이를 알려 주지 않아도 이 시간 뒤에는 창을 보여 준다. */
const REVEAL_FALLBACK_MS = 1500;
const PAPER = '#ffffff';

export interface PanelWindow {
  /** 아직 한 번도 열지 않았다면 null */
  current(): BrowserWindow | null;
  /** notice는 그 화면 위에 띄울 한 줄 안내(다른 화면에서 돌려보낸 이유 등) */
  open(route: PanelRoute, notice?: string | null): void;
  hide(): void;
  getLocation(): PanelLocation;
  /** 넓은 화면을 쓰는 동안 창을 넓고 높게 한다(높이를 주면 그 높이로). 끄면(또는 창을 숨기거나 다른 화면을 열면) 원래 크기로 돌아간다. */
  setViewer(on: PanelViewerInput): void;
  /** 화면 내용의 높이(CSS px, 제목 띠 포함)에 창 높이를 맞춘다. */
  fitHeight(contentHeight: number): void;
  /** 앱 종료 시 닫기를 숨김으로 바꾸지 않도록 한다. */
  allowClose(): void;
}

/** onHidden: 창이 숨겨질 때마다 부른다(X, Esc, 앱이 닫은 경우 모두). 창을 없앨 때는 부르지 않는다. */
export function createPanelWindow(onHidden: () => void = () => undefined): PanelWindow {
  let window: BrowserWindow | null = null;
  let location: PanelLocation = { route: 'login', notice: null };
  /** 크게 보기 중이면 돌아갈 자리와, 그동안 미뤄 둔 내용 높이 */
  let viewer: { restore: Rect; pendingHeight: number | null } | null = null;
  /** 창을 끄는 동안 미뤄 둔 높이 맞추기 */
  let hold: FitHold = NO_FIT_HOLD;
  let closable = false;
  // 처음에는 내용 높이를 받은 뒤에 보여 줘서, 빈 창이 줄어드는 모습이 보이지 않게 한다.
  let revealed = false;

  const reveal = (): void => {
    if (revealed || !window || window.isDestroyed()) return;
    revealed = true;
    window.show();
  };

  const create = (): BrowserWindow => {
    const created = new BrowserWindow({
      ...PANEL_WINDOW_SIZE,
      show: false,
      frame: false,
      transparent: false,
      backgroundColor: PAPER,
      resizable: false,
      maximizable: false,
      fullscreenable: false,
      // 1비트 화면에 맞게 OS가 그리는 부드러운 그림자와 둥근 모서리를 끈다.
      hasShadow: false,
      roundedCorners: false,
      title: APP_NAME,
      icon: APP_ICON_PATH,
      webPreferences: secureWebPreferences(PRELOAD_PATH),
    });
    created.removeMenu();
    created.once('ready-to-show', () => setTimeout(reveal, REVEAL_FALLBACK_MS));
    created.on('close', (event) => {
      if (closable) return;
      event.preventDefault();
      created.hide();
    });
    // 끄는 동안 창 크기를 바꾸면 놓는 순간 그 자리로 되돌아간다(panel-fit-hold.ts). 놓은 뒤에 맞춘다.
    // will-move와 moved는 사용자가 끌 때만 온다(Windows). macOS는 moved가 움직일 때마다 와서 첫 움직임 뒤로는 미루지 않는다(예전과 같다).
    created.on('will-move', () => holdFit({ type: 'drag-start' }));
    created.on('moved', () => holdFit({ type: 'drag-end' }));
    created.on('hide', () => {
      holdFit({ type: 'drag-end' });
      onHidden();
    });
    // 숨어 있던 창은 끌리는 중일 수 없다. moved를 놓쳐 미루기가 풀리지 않는 일이 있어도 다시 열 때는 풀린다.
    created.on('show', () => holdFit({ type: 'drag-end' }));
    // Windows 종료/로그오프는 before-quit 없이 오므로 여기서 닫기를 허용한다.
    created.on('session-end', () => {
      closable = true;
    });
    created.on('closed', () => {
      window = null;
      viewer = null;
      hold = NO_FIT_HOLD;
      revealed = false;
    });
    loadRenderer(created, 'panel');
    return created;
  };

  const fit = (contentHeight: number): void => {
    if (!window || window.isDestroyed()) return;
    const bounds = window.getBounds();
    const area = screen.getDisplayMatching(bounds).workArea;
    // 폭은 읽은 값을 되쓰지 않는다: 화면 배율이 정수가 아니면 읽을 때마다 1px씩 올림되어, 높이를 맞출 때마다 창이 옆으로 자란다.
    const next = { ...fitPanelBounds(contentHeight, bounds, area, PANEL_HEIGHT_LIMITS), width: PANEL_WINDOW_SIZE.width };
    if (next.height !== bounds.height || next.y !== bounds.y || next.width !== bounds.width) window.setBounds(next);
  };

  /** 높이 맞추기는 모두 여기를 거친다: 끄는 중이면 미뤄 두고, 크게 보는 중이면 돌아갈 때 맞출 높이만 기억한다. */
  const holdFit = (event: FitHoldEvent): void => {
    const step = reduceFitHold(hold, event);
    hold = step.state;
    if (step.apply === null) return;
    if (viewer) viewer.pendingHeight = step.apply;
    else fit(step.apply);
  };

  const leaveViewer = (): void => {
    const state = viewer;
    viewer = null;
    if (!state || !window || window.isDestroyed()) return;
    window.setBounds(state.restore);
    if (state.pendingHeight !== null) fit(state.pendingHeight);
  };

  return {
    current: () => window,
    open(route, notice = null) {
      location = { route, notice };
      leaveViewer();
      if (!window) {
        // 새로 만든 창은 렌더러가 준비되면 panel:get-route로 경로를 가져간다.
        window = create();
        return;
      }
      window.webContents.send(IPC.panelNavigate, location);
      // 아직 첫 높이를 기다리는 중이면 그때 나타난다.
      if (!revealed) return;
      window.show();
      window.focus();
    },
    hide() {
      leaveViewer();
      window?.hide();
    },
    getLocation: () => location,
    setViewer(on) {
      if (!on) return leaveViewer();
      if (viewer || !window || window.isDestroyed()) return;
      const bounds = window.getBounds();
      const area = screen.getDisplayMatching(bounds).workArea;
      viewer = { restore: bounds, pendingHeight: null };
      if (on !== true && on.narrow) {
        // 제자리에서 높이만 맞춘다. 아래로 넘치면 위로 올린다.
        const fixed = { min: on.height, max: on.height };
        window.setBounds({ ...fitPanelBounds(on.height, bounds, area, fixed), width: PANEL_WINDOW_SIZE.width });
        return;
      }
      const wanted = on === true ? PANEL_VIEWER_SIZE : { ...PANEL_VIEWER_SIZE, height: on.height };
      window.setBounds(viewerBounds(area, wanted));
    },
    fitHeight(contentHeight) {
      if (!window || window.isDestroyed()) return;
      holdFit({ type: 'fit', height: contentHeight });
      reveal();
    },
    allowClose() {
      closable = true;
    },
  };
}
