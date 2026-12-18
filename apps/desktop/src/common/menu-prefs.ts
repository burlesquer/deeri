import { z } from 'zod';

/**
 * 처음 메뉴 개인화: 어떤 칩을 숨기고 어떤 순서로 쌓을지. (순수 계산)
 * 이 PC에 계정별로 저장한다(main/menu-prefs-store.ts). 내 정보와 숨기기는 대상이 아니다: 항상 맨 아래에 남는다.
 * 칩이 늘거나 없어져도 저장해 둔 값이 깨지지 않도록, 모르는 id는 무시하고 새 칩은 기본 순서에서 바로 앞인 칩 아래에 넣는다.
 */
const MENU_ID_MAX_LENGTH = 40;
const MENU_ID_LIMIT = 32;

const menuIdSchema = z
  .string()
  .min(1)
  .max(MENU_ID_MAX_LENGTH)
  .regex(/^[a-z0-9-]+$/);
const menuIdsSchema = z.array(menuIdSchema).max(MENU_ID_LIMIT);

export const menuPrefsSchema = z.object({
  /** 위에서 아래로 쌓이는 순서 */
  order: menuIdsSchema,
  hidden: menuIdsSchema,
});

export interface MenuPrefs {
  readonly order: readonly string[];
  readonly hidden: readonly string[];
}

export const MENU_PREFS_SAVE_FAILED_MESSAGE = '메뉴 설정을 저장하지 못했습니다. 잠시 후 다시 시도해 주세요.';

export const DEFAULT_MENU_PREFS: MenuPrefs = { order: [], hidden: [] };

interface HasId {
  readonly id: string;
}

/**
 * 기본 순서의 칩들을 저장해 둔 순서로 늘어놓는다.
 * 순서에 없는 칩(새로 생긴 칩)은 기본 순서에서 바로 앞인 칩의 아래에 온다: 순서를 저장해 둔 사람도 새 메뉴를 제자리에서 본다.
 */
export function orderMenu<T extends HasId>(items: readonly T[], prefs: MenuPrefs): readonly T[] {
  const rank = new Map(prefs.order.map((id, index) => [id, index]));
  const known = items.filter((entry) => rank.has(entry.id));
  const saved: readonly T[] = [...known].sort((a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0));
  return items.reduce((placed, entry, index) => {
    if (rank.has(entry.id)) return placed;
    // 앞 칩은 저장된 것이거나 방금 넣은 것이라 항상 있다. 기본 순서의 첫 칩이면 맨 위(0)로 간다.
    const at = placed.findIndex((other) => other.id === items[index - 1]?.id) + 1;
    return [...placed.slice(0, at), entry, ...placed.slice(at)];
  }, saved);
}

export const isMenuHidden = (prefs: MenuPrefs, id: string): boolean => prefs.hidden.includes(id);

/** 메뉴에 실제로 보일 칩들. 숨긴 칩은 확인할 것(느낌표나 숫자)이 생겨도 보이지 않는다. */
export function arrangeMenu<T extends HasId>(items: readonly T[], prefs: MenuPrefs): readonly T[] {
  return orderMenu(items, prefs).filter((entry) => !isMenuHidden(prefs, entry.id));
}

/** 지금 있는 칩만 남겨 다시 적는다: 순서는 전부 채우고, 숨김에서는 없어진 칩을 뺀다. */
function normalized(items: readonly HasId[], prefs: MenuPrefs): MenuPrefs {
  const order = orderMenu(items, prefs).map((entry) => entry.id);
  return { order, hidden: order.filter((id) => isMenuHidden(prefs, id)) };
}

/** 칩을 한 칸 위(-1)나 아래(1)로 옮긴다. 끝에서 더 옮기려 하면 그대로다. */
export function moveMenu(items: readonly HasId[], prefs: MenuPrefs, id: string, by: -1 | 1): MenuPrefs {
  const current = normalized(items, prefs);
  const from = current.order.indexOf(id);
  const to = from + by;
  if (from < 0 || to < 0 || to >= current.order.length) return current;
  const order = current.order.map((entry, index) => {
    if (index === from) return current.order[to] ?? entry;
    if (index === to) return id;
    return entry;
  });
  return { ...current, order };
}

export function setMenuHidden(items: readonly HasId[], prefs: MenuPrefs, id: string, hidden: boolean): MenuPrefs {
  const current = normalized(items, prefs);
  const others = current.hidden.filter((entry) => entry !== id);
  if (!hidden || !current.order.includes(id)) return { ...current, hidden: others };
  // 숨김 목록도 메뉴 순서를 따른다.
  return { ...current, hidden: current.order.filter((entry) => entry === id || others.includes(entry)) };
}

/** 아무것도 숨기지 않았고 순서도 처음 그대로인지 */
export function isDefaultMenu(items: readonly HasId[], prefs: MenuPrefs): boolean {
  const current = normalized(items, prefs);
  return current.hidden.length === 0 && current.order.every((id, index) => items[index]?.id === id);
}
