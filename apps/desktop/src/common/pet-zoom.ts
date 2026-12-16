import { petShortcutPart, type PetKey, type PetPart } from './pet-shortcut';

/**
 * 펫 크기 조절. (순수 계산) 펫 창에서 Ctrl(맥은 Cmd) + '-' / '=' / '0' 으로 캐릭터를 줄이고 키운다.
 * Alt(맥은 Option)를 함께 누르면 캐릭터 대신 메뉴와 말풍선(글자가 있는 쪽)을 줄이고 키운다: 캐릭터만 작게 두고 메뉴는 읽기 좋은 크기로 둘 수 있다.
 * 크기 단계는 캐릭터 그림의 한 칸이 화면에서 차지하는 px다: 단계마다 정수여서 줄여도 그림이 뭉개지지 않는다. 메뉴도 같은 단계를 쓴다.
 * 가장 큰 단계(6)가 지금까지의 크기다. 창의 크기와 자리 계산(pet-layout.ts)은 이 크기를 기준으로 하므로 더 키우지는 않는다.
 */
export const PET_ZOOM_MAX = 6;
/** 절반 크기. 이보다 작으면 메뉴 글자를 읽을 수 없다. */
export const PET_ZOOM_MIN = 3;
export const DEFAULT_PET_ZOOM = PET_ZOOM_MAX;

export type PetZoomAction = 'in' | 'out' | 'reset';

const isStep = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= PET_ZOOM_MIN && value <= PET_ZOOM_MAX;

/** 저장해 둔 값이나 창에서 받은 값을 단계로 읽는다. 단계가 아니면 처음 크기 */
export const normalizePetZoom = (value: unknown): number => (isStep(value) ? value : DEFAULT_PET_ZOOM);

export function stepPetZoom(current: number, action: PetZoomAction): number {
  if (action === 'reset') return DEFAULT_PET_ZOOM;
  const next = normalizePetZoom(current) + (action === 'in' ? 1 : -1);
  return Math.min(Math.max(next, PET_ZOOM_MIN), PET_ZOOM_MAX);
}

/** 그 단계에서 화면에 곱할 배율(가장 큰 단계가 1) */
export const petZoomFactor = (zoom: number): number => normalizePetZoom(zoom) / PET_ZOOM_MAX;

/** 따로 줄이고 키우는 두 부분. menu에는 말풍선도 들어간다: 둘 다 글자를 읽는 곳이다. */
export type PetZoomPart = PetPart;

/** 부분마다 고른 크기 단계 */
export type PetZooms = Readonly<Record<PetZoomPart, number>>;

declare const petScaleBrand: unique symbol;

/**
 * 부분마다 화면에 곱할 배율(가장 큰 단계가 1). 자리 계산(pet-layout.ts)과 펫 창이 이 값을 쓴다.
 * 단계(PetZooms)와 모양이 같아 섞어 쓰기 쉬우므로 표식을 붙여 구분한다: petScaleOf로만 만든다.
 */
export type PetScale = Readonly<Record<PetZoomPart, number>> & { readonly [petScaleBrand]: true };

export const DEFAULT_PET_ZOOMS: PetZooms = { character: DEFAULT_PET_ZOOM, menu: DEFAULT_PET_ZOOM };

/** 창에서 받은 값을 부분마다의 단계로 읽는다. 단계가 아닌 부분은 처음 크기 */
export function normalizePetZooms(value: unknown): PetZooms {
  if (typeof value !== 'object' || value === null) return DEFAULT_PET_ZOOMS;
  const { character, menu } = value as { character?: unknown; menu?: unknown };
  return { character: normalizePetZoom(character), menu: normalizePetZoom(menu) };
}

export const petScaleOf = (zooms: PetZooms): PetScale =>
  ({ character: petZoomFactor(zooms.character), menu: petZoomFactor(zooms.menu) }) as PetScale;

/** 크기 조절 단축키 하나가 뜻하는 것: 어느 부분을 어떻게 */
export interface PetZoomCommand {
  part: PetZoomPart;
  action: PetZoomAction;
}

/** 한 부분만 바꾼 새 크기. 다른 부분은 그대로다. */
export const stepPetZooms = (current: PetZooms, command: PetZoomCommand): PetZooms => ({
  ...current,
  [command.part]: stepPetZoom(current[command.part], command.action),
});

/**
 * 브라우저 배율을 가장 가까운 단계로 옮긴다. 크기 조절이 없던 버전에서 브라우저의 축소 단축키로 줄여 둔 사람이
 * 업데이트한 뒤에도 비슷한 크기로 보게 한다. 읽을 수 없거나 1보다 크면 처음 크기
 */
export function petZoomFromFactor(factor: number): number {
  if (!Number.isFinite(factor)) return DEFAULT_PET_ZOOM;
  return Math.min(Math.max(Math.round(factor * PET_ZOOM_MAX), PET_ZOOM_MIN), PET_ZOOM_MAX);
}

/** 눌린 키 가운데 여기서 보는 부분 */
export type ZoomKey = PetKey;

// 맥에서 Option을 함께 누르면 같은 키가 다른 글자('≠', '–', 'º')를 낸다. 그래서 키의 자리(code)를 먼저 보고,
// 자리로 알 수 없을 때만 글자를 본다('+'가 따로 있는 자판 등).
const ACTION_BY_CODE: ReadonlyMap<string, PetZoomAction> = new Map([
  ['Minus', 'out'],
  ['NumpadSubtract', 'out'],
  ['Equal', 'in'],
  ['NumpadAdd', 'in'],
  ['Digit0', 'reset'],
  ['Numpad0', 'reset'],
]);
const ACTION_BY_KEY: ReadonlyMap<string, PetZoomAction> = new Map([
  ['-', 'out'],
  ['_', 'out'],
  ['+', 'in'],
  ['=', 'in'],
  ['0', 'reset'],
]);

const zoomActionOf = (input: ZoomKey): PetZoomAction | null =>
  ACTION_BY_CODE.get(input.code) ?? ACTION_BY_KEY.get(input.key) ?? null;

/**
 * 크기 조절 단축키면 그 뜻. 맥은 Cmd, 그 밖은 Ctrl과 함께 눌러야 한다.
 * Alt(맥은 Option)가 없으면 캐릭터, 있으면 메뉴다. Shift를 함께 누르면 아무것도 아니다: 키우는 키는 Shift 없는 '='(또는 숫자패드의 '+')다.
 */
export function petZoomCommand(input: ZoomKey, platform: string): PetZoomCommand | null {
  const part = petShortcutPart(input, platform);
  if (!part) return null;
  const action = zoomActionOf(input);
  return action ? { part, action } : null;
}
