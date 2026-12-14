import { readFileSync } from 'node:fs';
import { app, Menu, Tray, nativeImage, type MenuItemConstructorOptions, type NativeImage } from 'electron';
import type { PetPhase } from '../common/pet-visibility';
import { APP_ICON_PATH, APP_NAME, MAC_TRAY_ICON } from './app-identity';
import { trayView } from './windows/pet-phase';

export interface TrayActions {
  showPet(): void;
  hidePet(): void;
  quit(): void;
  /** 컴퓨터를 켤 때 자동 실행. 지원하지 않으면(개발 중, Linux) null이고 메뉴에 보이지 않는다. */
  autostart: { isEnabled(): boolean; setEnabled(enabled: boolean): void } | null;
  /** 업데이트 화면을 여는 메뉴 항목. label은 메뉴를 만들 때마다 읽는다("업데이트 확인", "새 버전 0.2.0 업데이트"). */
  update: { label(): string; open(): void };
}

export interface AppTray {
  /** 펫 상태에 맞춰 메뉴 글자("숨기기"/"보이기")와 툴팁을 바꾼다. */
  update(phase: PetPhase): void;
  /** 메뉴 글자가 바뀌었을 때(새 버전 발견 등) 지금 상태로 메뉴를 다시 만든다. */
  refresh(): void;
  destroy(): void;
}

/** macOS 메뉴 막대용 그림: 16pt 한 장에 레티나용 2배 그림을 덧붙인다. */
function macTrayImage(): NativeImage {
  const image = nativeImage.createFromPath(MAC_TRAY_ICON.path);
  try {
    image.addRepresentation({ scaleFactor: 2, buffer: readFileSync(MAC_TRAY_ICON.retinaPath) });
  } catch {
    // 2배 그림을 읽지 못해도 16pt 그림만으로 뜬다(레티나에서 조금 흐릴 뿐).
  }
  return image;
}

/** 반환된 객체는 가비지 컬렉션되지 않도록 호출한 쪽에서 붙잡고 있어야 한다. */
export function createTray(actions: TrayActions, initialPhase: PetPhase): AppTray {
  // Windows: .ico 안의 16/32px 항목 중 화면 배율에 맞는 것을 Windows가 고른다.
  // macOS: 메뉴 막대는 그림을 줄여 주지 않으므로 작은 그림을 직접 준다.
  const tray = new Tray(process.platform === 'darwin' ? macTrayImage() : APP_ICON_PATH);
  let phase = initialPhase;

  const toggle = (): void => {
    if (trayView(phase, APP_NAME).action === 'show') actions.showPet();
    else actions.hidePet();
  };

  /** 메뉴를 만들 때마다 OS의 실제 상태를 읽어 체크 표시를 맞춘다. */
  const autostartItems = (): MenuItemConstructorOptions[] => {
    const { autostart } = actions;
    if (!autostart) return [];
    return [
      {
        label: '컴퓨터를 켤 때 자동 실행',
        type: 'checkbox',
        checked: autostart.isEnabled(),
        click: (item) => {
          autostart.setEnabled(item.checked);
          // 실제로 바뀐 상태로 메뉴를 다시 만든다(등록에 실패했다면 체크가 되돌아간다).
          update(phase);
        },
      },
      { type: 'separator' },
    ];
  };

  const update = (next: PetPhase): void => {
    phase = next;
    const view = trayView(phase, APP_NAME);
    tray.setToolTip(view.tooltip);
    const items: MenuItemConstructorOptions[] = [
      { label: view.label, click: toggle },
      { type: 'separator' },
      ...autostartItems(),
      { label: actions.update.label(), click: actions.update.open },
    ];
    tray.setContextMenu(Menu.buildFromTemplate([...items, { label: '종료', click: actions.quit }]));
    // macOS: 메뉴 막대 아이콘은 노치 뒤로 밀려 보이지 않을 수 있다. 같은 항목을 Dock 아이콘의 메뉴에도 두어 거기서 다 할 수 있게 한다.
    // 종료는 Dock 메뉴에 macOS가 넣어 준다.
    if (process.platform === 'darwin') app.dock?.setMenu(Menu.buildFromTemplate(items));
  };

  update(initialPhase);
  // 왼쪽 클릭: 숨겨져 있으면 깨우고, 보이면 재운다.
  tray.on('click', toggle);
  // 작업 관리자 등 앱 밖에서 자동 실행을 바꿨을 수 있으므로, 메뉴를 열 때마다 다음에 보일 메뉴를 새로 만든다.
  if (actions.autostart) tray.on('right-click', () => update(phase));
  return { update, refresh: () => update(phase), destroy: () => tray.destroy() };
}
