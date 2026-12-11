import icoPath from '../../resources/icons/icon.ico?asset';
import pngPath from '../../resources/icons/icon-256.png?asset';
import png16Path from '../../resources/icons/icon-16.png?asset';
import png32Path from '../../resources/icons/icon-32.png?asset';

/** 창 제목, 트레이 말풍선, 작업 표시줄에 보이는 이름 */
export const APP_NAME = 'Deeri';

/** Windows가 작업 표시줄 묶음과 아이콘을 정하는 기준. electron-builder.yml의 appId와 같아야 한다. */
export const APP_USER_MODEL_ID = 'com.deeri.desktop';

/**
 * scripts/make-icons.mjs가 만든 앱 아이콘.
 * Windows에서는 여러 크기가 든 .ico를 써서 작업 표시줄, Alt-Tab, 트레이가 각자 맞는 크기를 고르게 한다.
 */
export const APP_ICON_PATH = process.platform === 'win32' ? icoPath : pngPath;

/**
 * macOS 메뉴 막대에 넣는 아이콘. 메뉴 막대는 받은 그림을 줄여 주지 않으므로(256px을 주면 그 크기로 박힌다)
 * 16pt짜리와, 레티나 화면용 2배(32px) 그림을 따로 준다.
 */
export const MAC_TRAY_ICON = { path: png16Path, retinaPath: png32Path } as const;
