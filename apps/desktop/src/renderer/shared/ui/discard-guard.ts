/** 폼을 그만두려는 순간의 상황 */
export interface CloseAttempt {
  /** 처음 값에서 달라진 입력이 있는지 */
  dirty: boolean;
  /** 요청이 진행 중인지: 시작한 일은 멈출 수 없다 */
  busy: boolean;
}

export type CloseDecision = 'ignore' | 'confirm' | 'close';

/** 취소나 Esc를 받았을 때 할 일: 진행 중이면 무시, 쓰던 내용이 있으면 한 번 묻고, 없으면 바로 닫는다. */
export function closeDecision({ dirty, busy }: CloseAttempt): CloseDecision {
  if (busy) return 'ignore';
  return dirty ? 'confirm' : 'close';
}

/** 폼 값이 처음과 달라졌는지. 폼 값은 문자열·숫자·불리언·배열로만 이루어진 평범한 객체다. */
export function isDirty<T>(initial: T, current: T): boolean {
  return JSON.stringify(initial) !== JSON.stringify(current);
}

/** Esc가 눌린 순간의 상황 */
export interface FormEscapeContext {
  key: string;
  /** 안쪽 폼이 이미 받아 갔는지 */
  defaultPrevented: boolean;
  /** 한글 조합 중인지: 이때의 Esc는 조합을 취소하는 키다 */
  isComposing: boolean;
  /** 폼보다 먼저 닫힐 것(확인 창, 펼친 날짜·시간 목록)이 열려 있는지: 그때의 Esc는 그것을 닫는다 */
  modalOpen: boolean;
}

/** 이 Esc를 폼이 받아야 하는지. 받으면 패널 전체를 닫는 처리기는 이어받지 않는다. */
export function shouldFormTakeEscape(context: FormEscapeContext): boolean {
  if (context.key !== 'Escape') return false;
  return !context.defaultPrevented && !context.isComposing && !context.modalOpen;
}
