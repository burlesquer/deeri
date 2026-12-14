/**
 * 펫 크기 조절. (순수 계산) 펫 창에서 Ctrl(맥은 Cmd) + '-' / '+' / '0' 으로 캐릭터와 메뉴, 말풍선을 함께 줄이고 키운다.
 * 크기 단계는 캐릭터 그림의 한 칸이 화면에서 차지하는 px다: 단계마다 정수여서 줄여도 그림이 뭉개지지 않는다.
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

/**
 * 브라우저 배율을 가장 가까운 단계로 옮긴다. 크기 조절이 없던 버전에서 브라우저의 축소 단축키로 줄여 둔 사람이
 * 업데이트한 뒤에도 비슷한 크기로 보게 한다. 읽을 수 없거나 1보다 크면 처음 크기
 */
export function petZoomFromFactor(factor: number): number {
  if (!Number.isFinite(factor)) return DEFAULT_PET_ZOOM;
  return Math.min(Math.max(Math.round(factor * PET_ZOOM_MAX), PET_ZOOM_MIN), PET_ZOOM_MAX);
}

/** 눌린 키 가운데 여기서 보는 부분(Electron의 before-input-event가 주는 값) */
export interface ZoomKey {
  key: string;
  code: string;
  control: boolean;
  meta: boolean;
  alt: boolean;
}

const OUT_KEYS: readonly string[] = ['-', '_'];
const OUT_CODES: readonly string[] = ['Minus', 'NumpadSubtract'];
// '+'는 Shift를 눌러야 나오는 자리에 있다: Shift 없이 같은 키('=')를 눌러도 키운다.
const IN_KEYS: readonly string[] = ['+', '='];
const IN_CODES: readonly string[] = ['Equal', 'NumpadAdd'];
const RESET_KEYS: readonly string[] = ['0'];
const RESET_CODES: readonly string[] = ['Digit0', 'Numpad0'];

/** 크기 조절 단축키면 그 동작. 맥은 Cmd, 그 밖은 Ctrl과 함께 눌러야 한다(Shift는 있어도 된다). */
export function petZoomAction(input: ZoomKey, platform: string): PetZoomAction | null {
  const mac = platform === 'darwin';
  const held = mac ? input.meta && !input.control : input.control && !input.meta;
  if (!held || input.alt) return null;
  if (OUT_KEYS.includes(input.key) || OUT_CODES.includes(input.code)) return 'out';
  if (IN_KEYS.includes(input.key) || IN_CODES.includes(input.code)) return 'in';
  if (RESET_KEYS.includes(input.key) || RESET_CODES.includes(input.code)) return 'reset';
  return null;
}
