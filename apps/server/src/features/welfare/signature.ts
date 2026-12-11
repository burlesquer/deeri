import { PNG } from 'pngjs';

/** 이미지에 대한 비율 좌표(0~1). 이 파일은 작업 스레드에서도 불리므로 다른 모듈에 기대지 않는다. */
export interface SignaturePoint {
  x: number;
  y: number;
}

/** 서명 잉크 (짙은 남색) */
const INK = { r: 20, g: 24, b: 44 } as const;
const MIN_THICKNESS_PX = 3;
/** 선 굵기 = 이미지 너비 / 300 (최소 3px) */
const WIDTH_PER_THICKNESS_PX = 300;
/** 서명 전체 길이 상한: (너비 + 높이)의 이 배수. 그리는 데 드는 시간을 묶어 둔다. */
const MAX_LENGTH_FACTOR = 60;
const BYTES_PER_PIXEL = 4;
const OPAQUE = 255;

interface Pixel {
  x: number;
  y: number;
}

export function thicknessFor(width: number): number {
  return Math.max(MIN_THICKNESS_PX, Math.round(width / WIDTH_PER_THICKNESS_PX));
}

function stampDot(image: PNG, center: Pixel, radius: number): void {
  const reach = Math.ceil(radius);
  for (let dy = -reach; dy <= reach; dy += 1) {
    for (let dx = -reach; dx <= reach; dx += 1) {
      if (dx * dx + dy * dy > radius * radius) continue;
      const x = Math.round(center.x) + dx;
      const y = Math.round(center.y) + dy;
      if (x < 0 || y < 0 || x >= image.width || y >= image.height) continue;
      const offset = (y * image.width + x) * BYTES_PER_PIXEL;
      image.data[offset] = INK.r;
      image.data[offset + 1] = INK.g;
      image.data[offset + 2] = INK.b;
      image.data[offset + 3] = OPAQUE;
    }
  }
}

/** 두 점 사이를 1px 간격으로 점을 찍어 둥근 선으로 잇는다. */
function drawSegment(image: PNG, from: Pixel, to: Pixel, radius: number): void {
  const steps = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y)));
  for (let step = 0; step <= steps; step += 1) {
    const t = step / steps;
    stampDot(image, { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t }, radius);
  }
}

const lengthOf = (points: readonly Pixel[]): number =>
  points.slice(1).reduce((total, point, index) => {
    const previous = points[index];
    return previous ? total + Math.hypot(point.x - previous.x, point.y - previous.y) : total;
  }, 0);

export interface ImageSize {
  width: number;
  height: number;
}

type Strokes = readonly (readonly SignaturePoint[])[];

const toPixel = (point: SignaturePoint, size: ImageSize): Pixel => ({
  x: point.x * (size.width - 1),
  y: point.y * (size.height - 1),
});

/**
 * 서명이 그 크기의 이미지에 그리기에 너무 긴지. 이미지를 풀기 전에, 저장해 둔 크기만으로 확인한다
 * (그리는 시간은 선 길이에 비례한다).
 */
export function isSignatureTooLong(strokes: Strokes, size: ImageSize): boolean {
  const total = strokes.reduce(
    (sum, stroke) => sum + lengthOf(stroke.map((point) => toPixel(point, size))),
    0,
  );
  return total > (size.width + size.height) * MAX_LENGTH_FACTOR;
}

/**
 * 캡처 PNG 위에 서명을 그려 새 PNG를 돌려준다. 점은 이미지에 대한 비율 좌표(0~1)다.
 * 점이 하나뿐인 획은 점으로 찍힌다. 큰 이미지는 몇 초씩 걸리므로 요청 처리 중에는
 * 직접 부르지 않고 signatureRenderer(별도 스레드)를 거친다.
 */
export function drawSignature(png: Uint8Array, strokes: Strokes): Buffer {
  const image = PNG.sync.read(Buffer.from(png.buffer, png.byteOffset, png.byteLength));
  const radius = thicknessFor(image.width) / 2;
  for (const stroke of strokes) {
    const [first, ...rest] = stroke.map((point) => toPixel(point, image));
    if (!first) continue;
    stampDot(image, first, radius);
    rest.reduce((previous, point) => {
      drawSegment(image, previous, point, radius);
      return point;
    }, first);
  }
  return PNG.sync.write(image);
}
