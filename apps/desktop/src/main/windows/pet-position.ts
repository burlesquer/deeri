import { keepRectOf, PET_BODY_SIZE, settlePet, windowPositionOf } from '../../common/pet-layout';
import type { PetScale } from '../../common/pet-zoom';
import { bestArea, defaultPosition, type Point, type Rect } from './geometry';

/**
 * 앱을 켤 때 펫 창이 놓일 자리.
 * - 저장된 위치(몸통 상자의 왼쪽 위)가 없으면 주 디스플레이의 오른쪽 아래: 메뉴가 옆으로 비키지 않고 펼쳐지는 자리다.
 * - 있으면 캐릭터가 가장 많이 걸친 디스플레이 안으로 캐릭터만 들여놓는다. 캐릭터가 어느 디스플레이에도 없으면(모니터를 뗀 경우) 처음 자리로 간다.
 */
export function resolvePetWindow(
  savedBody: Point | null,
  scale: PetScale,
  workAreas: readonly Rect[],
  primary: Rect,
): Point {
  const start = settlePet(windowPositionOf(defaultPosition(PET_BODY_SIZE, primary)), scale, primary);
  if (!savedBody) return start;
  const window = windowPositionOf(savedBody);
  const area = bestArea(keepRectOf(window, scale), workAreas);
  return area ? settlePet(window, scale, area) : start;
}

const overlaps = (a: Rect, b: Rect): boolean =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/**
 * 끄는 동안의 창 자리. target은 커서를 그대로 따라간 자리, nearest는 그 자리에서 가장 가까운 디스플레이의 작업 영역이다.
 * - 한 화면 안에서는 쉴 수 있는 자리(settlePet)까지만 따라간다: 가장자리에서 멈추고, 놓는 순간 튕겨 돌아오지 않는다.
 * - 캐릭터가 두 화면에 걸쳐 있는 동안은 그대로 따라간다: 한쪽에 붙잡으면 화면 사이를 넘을 때 걸렸다가 튄다.
 *   걸친 채로 놓으면 놓는 순간 더 많이 걸친 화면 안으로 들어간다(pet.ts의 dragEnd).
 */
export function dragPetWindow(target: Point, scale: PetScale, workAreas: readonly Rect[], nearest: Rect): Point {
  const keep = keepRectOf(target, scale);
  const touched = workAreas.filter((area) => overlaps(keep, area));
  if (touched.length > 1) return target;
  return settlePet(target, scale, touched[0] ?? nearest);
}

/** 배율이 100%가 아닌 화면에서는 픽셀 환산의 반올림으로 창 크기가 이만큼 어긋나 보일 수 있다. */
const SIZE_ROUNDING = 1;

/** 운영체제가 창의 크기를 바꿨는지 본다(화면 높이로 줄인 경우 등). 반올림으로 1px 어긋난 것은 넘긴다. */
export function isPetWindowResized(
  actual: { width: number; height: number },
  requested: { width: number; height: number }
): boolean {
  return (
    Math.abs(actual.width - requested.width) > SIZE_ROUNDING ||
    Math.abs(actual.height - requested.height) > SIZE_ROUNDING
  );
}
