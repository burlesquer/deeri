import { WELFARE_LIMITS, welfareSignSchema, type WelfareSignaturePoint } from '@deeri/shared';

/**
 * 서명 좌표. (순수 계산)
 * 획의 점은 캡처 이미지에 대한 비율(0~1)로 보관한다. 이미지가 화면에서 얼마나 크게 보이든,
 * 뷰어를 얼마나 스크롤했든 같은 자리를 가리키고, 서버가 원본 크기의 이미지 위에 그대로 그려 넣는다.
 */
export type Stroke = readonly WelfareSignaturePoint[];
export type Strokes = readonly Stroke[];

/** 화면에서 이미지가 지금 차지하는 자리 (getBoundingClientRect의 값: 스크롤이 이미 반영돼 있다) */
export interface ImageBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

const clamp01 = (value: number): number => Math.min(Math.max(value, 0), 1);

/** 포인터의 화면 좌표를 이미지에 대한 비율 좌표로. 이미지 밖으로 나간 점은 가장자리에 붙인다. */
export function toRatioPoint(clientX: number, clientY: number, box: ImageBox): WelfareSignaturePoint {
  if (box.width <= 0 || box.height <= 0) return { x: 0, y: 0 };
  return { x: clamp01((clientX - box.left) / box.width), y: clamp01((clientY - box.top) / box.height) };
}

/** 비율 좌표를 그릴 면(캔버스)의 픽셀 좌표로 */
export function toCanvasPoint(
  point: WelfareSignaturePoint,
  size: { width: number; height: number },
): { x: number; y: number } {
  return { x: point.x * size.width, y: point.y * size.height };
}

/** 새 획을 시작한다. 획 수가 한도에 닿았으면 그대로 둔다. */
export function beginStroke(strokes: Strokes, point: WelfareSignaturePoint): Strokes {
  if (strokes.length >= WELFARE_LIMITS.signatureStrokesMax) return strokes;
  return [...strokes, [point]];
}

/** 그리고 있는 획(마지막 획)에 점을 잇는다. 점 수가 한도에 닿았거나 같은 자리면 그대로 둔다. */
export function extendStroke(strokes: Strokes, point: WelfareSignaturePoint): Strokes {
  const current = strokes.at(-1);
  if (!current || current.length >= WELFARE_LIMITS.signaturePointsMax) return strokes;
  const last = current.at(-1);
  if (last && last.x === point.x && last.y === point.y) return strokes;
  return [...strokes.slice(0, -1), [...current, point]];
}

/** 서버가 받을 수 있는 서명인지 (획이 하나 이상이고 한도 안) */
export const canSubmitSignature = (strokes: Strokes): boolean => welfareSignSchema.safeParse({ strokes }).success;

/** 더 그릴 수 있는지: 획 수 한도에 닿으면 새 획을 받지 않는다. */
export const canBeginStroke = (strokes: Strokes): boolean => strokes.length < WELFARE_LIMITS.signatureStrokesMax;
