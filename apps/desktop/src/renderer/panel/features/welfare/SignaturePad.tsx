import { useEffect, useRef, type PointerEvent } from 'react';
import { beginStroke, canBeginStroke, extendStroke, toCanvasPoint, toRatioPoint, type Strokes } from './signature';

/** 서명 선의 굵기(CSS px). 서버가 원본 이미지에 그려 넣을 때의 굵기는 서버가 정한다. */
const LINE_WIDTH = 3;
const INK = '#111111';

export interface SignaturePadProps {
  strokes: Strokes;
  onChange: (strokes: Strokes) => void;
  disabled?: boolean;
  /** 화면 낭독기에 읽어 줄 이름. 기본은 그리는 자리의 안내 */
  label?: string;
}

function draw(canvas: HTMLCanvasElement, strokes: Strokes): void {
  const context = canvas.getContext('2d');
  if (!context) return;
  const size = { width: canvas.width, height: canvas.height };
  const scale = window.devicePixelRatio || 1;
  context.clearRect(0, 0, size.width, size.height);
  context.strokeStyle = INK;
  context.fillStyle = INK;
  context.lineWidth = LINE_WIDTH * scale;
  context.lineCap = 'square';
  context.lineJoin = 'miter';
  for (const stroke of strokes) {
    const [first, ...rest] = stroke.map((point) => toCanvasPoint(point, size));
    if (!first) continue;
    if (rest.length === 0) {
      // 한 번 찍기만 한 점
      const dot = LINE_WIDTH * scale;
      context.fillRect(first.x - dot / 2, first.y - dot / 2, dot, dot);
      continue;
    }
    context.beginPath();
    context.moveTo(first.x, first.y);
    for (const point of rest) context.lineTo(point.x, point.y);
    context.stroke();
  }
}

const DRAW_LABEL = '서명을 그리는 자리. 마우스나 펜으로 그립니다.';

/**
 * 서명 면. 부모(캡처 이미지를 감싼 상자나 서명 칸)를 꼭 채운다. disabled면 받은 획을 그리기만 한다(서명 보기).
 * 점은 이 면이 화면에서 지금 차지하는 자리에 대한 비율로 저장하므로, 뷰어를 스크롤하거나 창 크기가 달라져도 어긋나지 않는다.
 */
export function SignaturePad({ strokes, onChange, disabled = false, label = DRAW_LABEL }: SignaturePadProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const latest = useRef(strokes);
  latest.current = strokes;

  // 보이는 크기가 바뀌면 그리는 면의 해상도를 맞추고 다시 그린다.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const resize = (): void => {
      const scale = window.devicePixelRatio || 1;
      canvas.width = Math.round(canvas.clientWidth * scale);
      canvas.height = Math.round(canvas.clientHeight * scale);
      draw(canvas, latest.current);
    };
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    resize();
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (canvasRef.current) draw(canvasRef.current, strokes);
  }, [strokes]);

  const pointAt = (event: PointerEvent<HTMLCanvasElement>) =>
    toRatioPoint(event.clientX, event.clientY, event.currentTarget.getBoundingClientRect());

  const onPointerDown = (event: PointerEvent<HTMLCanvasElement>): void => {
    if (disabled || !event.isPrimary || event.button !== 0 || !canBeginStroke(latest.current)) return;
    // 그리는 동안 포인터가 면 밖으로 나가도 계속 받는다.
    event.currentTarget.setPointerCapture(event.pointerId);
    drawing.current = true;
    onChange(beginStroke(latest.current, pointAt(event)));
  };

  const onPointerMove = (event: PointerEvent<HTMLCanvasElement>): void => {
    if (!drawing.current) return;
    const next = extendStroke(latest.current, pointAt(event));
    if (next !== latest.current) onChange(next);
  };

  const finish = (event: PointerEvent<HTMLCanvasElement>): void => {
    if (!drawing.current) return;
    drawing.current = false;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };

  return (
    <canvas
      ref={canvasRef}
      className="signature-pad"
      data-disabled={disabled || undefined}
      role="img"
      aria-label={label}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={finish}
      onPointerCancel={finish}
    />
  );
}
