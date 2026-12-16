import { useCallback, useEffect, useRef, type PointerEvent } from 'react';

/** 이만큼 움직이기 전에는 끌기가 아니라 클릭으로 본다. */
const DRAG_THRESHOLD_PX = 5;

interface Gesture {
  startX: number;
  startY: number;
  moved: boolean;
}

export interface PetDrag {
  handlers: {
    onPointerDown(event: PointerEvent<HTMLElement>): void;
    onPointerMove(event: PointerEvent<HTMLElement>): void;
    onPointerUp(event: PointerEvent<HTMLElement>): void;
    onPointerCancel(event: PointerEvent<HTMLElement>): void;
    onLostPointerCapture(event: PointerEvent<HTMLElement>): void;
  };
  /** 방금 끝난 포인터 동작이 끌기였는지. 읽으면 초기화된다. (클릭 무시용) */
  consumeDragged(): boolean;
  isDragging(): boolean;
}

/**
 * 캐릭터를 끌어 창을 옮긴다. 끌기가 시작되는 순간 onDragStart를 한 번 부른다(말풍선을 거두는 데 쓴다).
 * 실제 이동은 메인 프로세스가 OS 커서 좌표의 변화량으로 계산하므로, 창이 움직여도 좌표가 흔들리지 않는다.
 * pinned(자리 고정, common/pet-pin.ts)인 동안에는 누른 채 움직여도 끌기로 치지 않는다: 누른 것으로 남아 메뉴가 열린다.
 */
export function usePetDrag(onDragStart?: () => void, pinned = false): PetDrag {
  const gesture = useRef<Gesture | null>(null);
  const locked = useRef(pinned);
  locked.current = pinned;
  const dragged = useRef(false);
  const frame = useRef<number | null>(null);

  const cancelFrame = useCallback(() => {
    if (frame.current !== null) window.cancelAnimationFrame(frame.current);
    frame.current = null;
  }, []);

  useEffect(() => cancelFrame, [cancelFrame]);

  const finish = useCallback(
    (event: PointerEvent<HTMLElement>) => {
      const current = gesture.current;
      if (!current) return;
      gesture.current = null;
      cancelFrame();
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
      if (!current.moved) return;
      dragged.current = true;
      window.deeri.pet.dragEnd();
    },
    [cancelFrame],
  );

  const onPointerDown = useCallback((event: PointerEvent<HTMLElement>) => {
    if (event.button !== 0) return;
    dragged.current = false;
    gesture.current = { startX: event.screenX, startY: event.screenY, moved: false };
    event.currentTarget.setPointerCapture(event.pointerId);
  }, []);

  const onPointerMove = useCallback(
    (event: PointerEvent<HTMLElement>) => {
      const current = gesture.current;
      if (!current) return;
      // 버튼을 뗀 이벤트를 놓친 경우(다른 창이 포커스를 가져간 경우 등) 여기서 끝낸다.
      if (event.buttons === 0) {
        finish(event);
        return;
      }
      if (!current.moved) {
        if (locked.current) return;
        const distance = Math.abs(event.screenX - current.startX) + Math.abs(event.screenY - current.startY);
        if (distance < DRAG_THRESHOLD_PX) return;
        gesture.current = { ...current, moved: true };
        window.deeri.pet.dragStart();
        onDragStart?.();
      }
      // 포인터 이벤트가 아무리 잦아도 창 이동 요청은 화면 프레임당 한 번만 보낸다.
      if (frame.current !== null) return;
      frame.current = window.requestAnimationFrame(() => {
        frame.current = null;
        if (gesture.current?.moved) window.deeri.pet.dragMove();
      });
    },
    [finish, onDragStart],
  );

  const consumeDragged = useCallback(() => {
    const value = dragged.current;
    dragged.current = false;
    return value;
  }, []);

  const isDragging = useCallback(() => gesture.current !== null, []);

  return {
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp: finish,
      onPointerCancel: finish,
      onLostPointerCapture: finish,
    },
    consumeDragged,
    isDragging,
  };
}
