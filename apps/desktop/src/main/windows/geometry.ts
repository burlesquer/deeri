export interface Point {
  x: number;
  y: number;
}

export interface Size {
  width: number;
  height: number;
}

export interface Rect extends Point, Size {}

const EDGE_MARGIN = 24;

const clamp = (value: number, min: number, max: number): number =>
  Math.min(Math.max(value, min), Math.max(min, max));

/** 창 전체가 작업 영역 안에 들어오도록 위치를 조정한다. */
export function clampToArea(position: Point, size: Size, area: Rect): Point {
  return {
    x: Math.round(clamp(position.x, area.x, area.x + area.width - size.width)),
    y: Math.round(clamp(position.y, area.y, area.y + area.height - size.height)),
  };
}

export interface HeightLimits {
  min: number;
  max: number;
}

/**
 * 패널 창을 내용 높이에 맞춘다.
 * 높이는 [min, max]와 작업 영역 안으로 제한하고, 아래로 넘치면 창을 위로 올린다. 가로 위치와 폭은 그대로다.
 */
export function fitPanelBounds(contentHeight: number, bounds: Rect, area: Rect, limits: HeightLimits): Rect {
  const height = Math.round(clamp(Math.ceil(contentHeight), limits.min, Math.min(limits.max, area.height)));
  const y = Math.round(clamp(bounds.y, area.y, area.y + area.height - height));
  return { x: bounds.x, y, width: bounds.width, height };
}

/**
 * 캡처를 크게 볼 때의 패널 자리: 원하는 크기를 작업 영역 안으로 줄이고,
 * 원래 창의 가운데를 기준으로 넓힌 뒤 영역 밖으로 나가지 않게 당긴다.
 */
export function viewerBounds(bounds: Rect, area: Rect, wanted: Size): Rect {
  const size: Size = {
    width: Math.min(wanted.width, area.width),
    height: Math.min(wanted.height, area.height),
  };
  const centered: Point = { x: bounds.x + (bounds.width - size.width) / 2, y: bounds.y };
  return { ...clampToArea(centered, size, area), ...size };
}

/** 처음 실행했을 때의 자리: 작업 영역 오른쪽 아래 */
export function defaultPosition(size: Size, area: Rect): Point {
  return {
    x: area.x + area.width - size.width - EDGE_MARGIN,
    y: area.y + area.height - size.height,
  };
}

function overlapArea(a: Rect, b: Rect): number {
  const width = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const height = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return width > 0 && height > 0 ? width * height : 0;
}

/** 그 상자와 가장 많이 겹치는 작업 영역. 어느 것과도 겹치지 않으면(모니터를 뗀 경우) null */
export function bestArea(rect: Rect, workAreas: readonly Rect[]): Rect | null {
  const best = workAreas.reduce<{ area: Rect; overlap: number } | null>((acc, area) => {
    const overlap = overlapArea(rect, area);
    return overlap > (acc?.overlap ?? 0) ? { area, overlap } : acc;
  }, null);
  return best?.area ?? null;
}

/**
 * 저장된 위치를 지금 연결된 디스플레이에 맞춘다.
 * 저장값이 없거나 어느 디스플레이와도 겹치지 않으면(모니터를 뗀 경우) 주 디스플레이의 기본 자리로 간다.
 */
export function resolvePosition(
  saved: Point | null,
  size: Size,
  workAreas: readonly Rect[],
  primary: Rect,
): Point {
  if (!saved) return defaultPosition(size, primary);
  const area = bestArea({ ...saved, ...size }, workAreas);
  return area ? clampToArea(saved, size, area) : defaultPosition(size, primary);
}
