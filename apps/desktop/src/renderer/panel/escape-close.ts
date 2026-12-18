/** Esc가 눌린 순간의 상황 */
export interface EscapeContext {
  key: string;
  /** 다른 처리기가 이미 받아 갔는지 (캡처 뷰어처럼 안쪽 층이 먼저 닫힌다) */
  defaultPrevented: boolean;
  /** 한글 조합 중인지: 이때의 Esc는 조합을 취소하는 키다 */
  isComposing: boolean;
  /** 확인 창 같은 모달이 열려 있는지: 그때의 Esc는 그 창을 닫는다 */
  modalOpen: boolean;
}

/**
 * 펼친 드롭다운의 Esc인지. 그 목록만 닫아야 하므로 다른 모든 Esc 처리기에는 넘기지 않는다.
 * (목록을 브라우저의 창이 아니라 페이지 안에 그리면서부터 Esc가 페이지에도 온다.)
 */
export const isEscapeForOpenSelect = (key: string, hasOpenSelect: boolean): boolean => key === 'Escape' && hasOpenSelect;

/** 드롭다운이 펼쳐진 동안의 Esc를 다른 처리기보다 먼저 받아서 막는다. 화면을 그리기 전에 한 번 건다. */
export function keepEscapeInOpenSelect(): void {
  window.addEventListener(
    'keydown',
    (event) => {
      // 기본 동작(목록 닫기)은 막지 않는다.
      if (isEscapeForOpenSelect(event.key, document.querySelector('select:open') !== null)) event.stopImmediatePropagation();
    },
    true,
  );
}

/** Esc로 패널을 닫아도 되는지. 닫기는 제목 띠의 X와 같은 동작이다. */
export function shouldCloseOnEscape(context: EscapeContext): boolean {
  if (context.key !== 'Escape') return false;
  return !context.defaultPrevented && !context.isComposing && !context.modalOpen;
}
