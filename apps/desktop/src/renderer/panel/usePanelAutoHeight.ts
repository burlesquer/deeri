import { useEffect, type RefObject } from 'react';
import { DIALOG_HEIGHT_EVENT } from '../shared/ui/dialog-height';

/**
 * 화면 내용의 높이가 바뀔 때마다 메인 프로세스에 알려 창 높이를 맞춘다.
 * 보내는 값은 제목 띠와 테두리, 본문 여백을 더한 창 전체 높이(CSS px)다. 범위 제한은 메인이 한다.
 */
/** 화면 배율이 정수가 아니면 창 높이가 1px쯤 어긋나 스크롤이 생길 수 있어 조금 여유를 둔다. */
const FIT_SLACK_PX = 2;

export function usePanelAutoHeight(
  bodyRef: RefObject<HTMLElement | null>,
  contentRef: RefObject<HTMLElement | null>,
): void {
  useEffect(() => {
    const body = bodyRef.current;
    const content = contentRef.current;
    const frame = body?.parentElement;
    if (!body || !content || !frame) return;
    let last = 0;
    /** 열려 있는 확인 창이 요구하는 창 높이. 화면 내용보다 크면 이쪽에 맞춘다. */
    let dialogNeed = 0;

    const measure = (): void => {
      const contentHeight = content.getBoundingClientRect().height;
      // 아직 화면이 그려지지 않았으면 기다린다.
      if (contentHeight <= 0) return;
      const style = getComputedStyle(body);
      const padding = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
      const chrome = frame.offsetHeight - body.offsetHeight;
      const total = Math.max(Math.ceil(chrome + padding + contentHeight) + FIT_SLACK_PX, dialogNeed);
      if (total === last) return;
      last = total;
      window.deeri.panel.fitHeight(total);
    };

    const onDialogHeight = (event: Event): void => {
      dialogNeed = event instanceof CustomEvent && typeof event.detail === 'number' ? event.detail : 0;
      measure();
    };

    const observer = new ResizeObserver(measure);
    observer.observe(content);
    window.addEventListener(DIALOG_HEIGHT_EVENT, onDialogHeight);
    measure();
    return () => {
      observer.disconnect();
      window.removeEventListener(DIALOG_HEIGHT_EVENT, onDialogHeight);
    };
  }, [bodyRef, contentRef]);
}
