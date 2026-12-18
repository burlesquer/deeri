import type { MenuLevel } from './menu-items';

/**
 * 고정한 메뉴(common/pet-pin.ts)가 펫 창에서 어떻게 움직이는지. (순수 계산)
 * 고정한 메뉴는 펫이 깨어 있는 동안 늘 펼쳐져 있다: 숨었다 돌아오거나 앱을 다시 켜면 보고 있던 단계로 다시 펼친다.
 */

/** 단계가 늘면 여기도 채워야 컴파일된다. */
const MENU_LEVELS: Record<MenuLevel, true> = {
  main: true,
  welfare: true,
  asana: true,
  mailplug: true,
  assets: true,
  parking: true,
  weeklyReport: true,
  team: true,
};

const isMenuLevel = (value: string): value is MenuLevel => Object.hasOwn(MENU_LEVELS, value);

/** 기억해 둔 단계 이름을 읽는다. 없거나 모르는 이름이면 처음 메뉴다. 지금 볼 수 없는 단계는 화면이 effectiveLevel로 가린다. */
export const pinnedMenuLevel = (name: string | null): MenuLevel => (name !== null && isMenuLevel(name) ? name : 'main');

/** 고정한 메뉴를 둘러싼 사정 */
export interface PinnedMenuMoment {
  /** 메뉴를 고정했는지 */
  pinned: boolean;
  /** 펫이 깨어 있는지 (숨었거나 전환 중이면 false) */
  awake: boolean;
  /** 메뉴가 이미 열려 있는지 */
  open: boolean;
}

/** 고정한 메뉴를 펼쳐야 하는지: 깨어 있는데 닫혀 있을 때 */
export const shouldOpenPinnedMenu = ({ pinned, awake, open }: PinnedMenuMoment): boolean => pinned && awake && !open;
