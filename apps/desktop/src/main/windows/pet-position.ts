import { keepRectOf, PET_BODY_SIZE, settlePet, windowPositionOf } from '../../common/pet-layout';
import { bestArea, defaultPosition, type Point, type Rect } from './geometry';

/**
 * 앱을 켤 때 펫 창이 놓일 자리.
 * - 저장된 위치(몸통 상자의 왼쪽 위)가 없으면 주 디스플레이의 오른쪽 아래: 메뉴가 옆으로 비키지 않고 펼쳐지는 자리다.
 * - 있으면 캐릭터가 가장 많이 걸친 디스플레이 안으로 캐릭터만 들여놓는다. 캐릭터가 어느 디스플레이에도 없으면(모니터를 뗀 경우) 처음 자리로 간다.
 */
export function resolvePetWindow(
  savedBody: Point | null,
  factor: number,
  workAreas: readonly Rect[],
  primary: Rect,
): Point {
  const start = settlePet(windowPositionOf(defaultPosition(PET_BODY_SIZE, primary)), factor, primary);
  if (!savedBody) return start;
  const window = windowPositionOf(savedBody);
  const area = bestArea(keepRectOf(window, factor), workAreas);
  return area ? settlePet(window, factor, area) : start;
}
