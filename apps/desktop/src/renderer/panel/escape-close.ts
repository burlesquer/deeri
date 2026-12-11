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

/** Esc로 패널을 닫아도 되는지. 닫기는 제목 띠의 X와 같은 동작이다. */
export function shouldCloseOnEscape(context: EscapeContext): boolean {
  if (context.key !== 'Escape') return false;
  return !context.defaultPrevented && !context.isComposing && !context.modalOpen;
}
