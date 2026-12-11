/**
 * 확인 창이 화면(패널 창)보다 클 수 있다: 탈퇴 구역처럼 내용이 짧은 화면에서 긴 확인 창을 띄울 때.
 * 확인 창은 자기에게 필요한 창 높이를 이 이벤트로 알리고, 패널은 그만큼 창을 키운다.
 */
export const DIALOG_HEIGHT_EVENT = 'deeri:dialog-height';

/** 확인 창 위아래에 남길 여백의 합. 딱딱한 그림자(8px)와 브라우저 기본 여백이 들어갈 자리다. */
export const DIALOG_WINDOW_MARGIN = 48;

/** 확인 창 높이에 맞는 창 높이. 닫혀 있으면(0) 필요한 높이도 없다. */
export function windowHeightForDialog(dialogHeight: number): number {
  return dialogHeight > 0 ? Math.ceil(dialogHeight) + DIALOG_WINDOW_MARGIN : 0;
}

/** 열려 있는 창별 높이. 키는 창마다 다른 id */
export type DialogHeights = Readonly<Record<string, number>>;

/** 한 창의 높이를 반영한 새 기록. 닫힌 창(0 이하)은 기록에서 뺀다. (순수 계산) */
export function withDialogHeight(heights: DialogHeights, id: string, dialogHeight: number): DialogHeights {
  const { [id]: _previous, ...others } = heights;
  return dialogHeight > 0 ? { ...others, [id]: dialogHeight } : others;
}

/** 창이 겹쳐 열려 있으면(팀원 정보 위의 확인 창) 그중 가장 큰 것에 맞춘다. 열린 창이 없으면 0 */
export const tallestDialog = (heights: DialogHeights): number => Math.max(0, ...Object.values(heights));

const SINGLE_DIALOG_ID = 'dialog';
let openHeights: DialogHeights = {};

/**
 * 창 하나의 높이를 알린다. 0이면 닫혔다는 뜻이다.
 * 위에 뜬 창이 닫혀도 아래 창이 아직 열려 있으면 그 높이가 계속 유지된다.
 */
export function announceDialogHeight(dialogHeight: number, id: string = SINGLE_DIALOG_ID): void {
  openHeights = withDialogHeight(openHeights, id, dialogHeight);
  window.dispatchEvent(
    new CustomEvent<number>(DIALOG_HEIGHT_EVENT, { detail: windowHeightForDialog(tallestDialog(openHeights)) }),
  );
}
