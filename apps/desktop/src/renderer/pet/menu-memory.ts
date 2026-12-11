import type { MenuLevel } from './menu-items';

/**
 * 메뉴가 "어디를 보고 있었는지" 기억한다. (순수 계산)
 * 칩으로 패널을 열면 메뉴는 접히지만 그때의 단계를 기억해 두었다가, 패널이 닫히면(X, Esc, 앱이 닫은 경우 모두)
 * 같은 단계로 다시 펼친다. 그사이 사용자가 메뉴를 직접 여닫았거나 숨기기·로그아웃을 골랐으면 잊는다.
 * 기억한 단계를 지금 볼 수 없으면(로그인 직후, 팀을 나간 뒤) 화면이 effectiveLevel로 처음 메뉴를 보여 준다.
 */
export type MenuMemory = MenuLevel | null;

export const NO_MENU_MEMORY: MenuMemory = null;

export type MenuMemoryEvent =
  /** 칩을 골라 패널을 열었다. 패널이 떠 있는 채로 다른 화면을 열면 새 단계가 남는다. */
  | { type: 'panel-chosen'; level: MenuLevel }
  /** 캐릭터를 눌러 메뉴를 직접 열거나 닫았다. */
  | { type: 'user-toggled' }
  /** 펫 창에서 Esc로 메뉴를 닫았다. */
  | { type: 'escape' }
  /** 숨기기나 로그아웃을 골랐다. */
  | { type: 'left' }
  /** 펫이 숨기 시작했다. */
  | { type: 'asleep' }
  /** 패널이 닫혔다: 다시 펼칠지는 panelHiddenStep이 정하고, 기억은 한 번 쓰면 지운다. */
  | { type: 'panel-hidden' };

export function reduceMenuMemory(memory: MenuMemory, event: MenuMemoryEvent): MenuMemory {
  return event.type === 'panel-chosen' ? event.level : NO_MENU_MEMORY;
}

/** 패널이 닫히는 순간의 펫 사정 */
export interface PetMoment {
  /** 펫이 깨어 있는지 (숨었거나 전환 중이면 false) */
  awake: boolean;
  dragging: boolean;
  /** 메뉴가 이미 열려 있는지 */
  open: boolean;
}

export type PanelHiddenStep = { kind: 'stay' } | { kind: 'reopen'; level: MenuLevel };

/** 패널이 닫혔을 때 메뉴를 어떻게 할지 */
export function panelHiddenStep(memory: MenuMemory, moment: PetMoment): PanelHiddenStep {
  if (memory === null || !moment.awake || moment.dragging || moment.open) return { kind: 'stay' };
  return { kind: 'reopen', level: memory };
}
