import { useEffect, type RefObject } from 'react';
import { DIALOG_HEIGHT_EVENT } from '../shared/ui/dialog-height';
import { panelHeightFor } from './panel-height';

/** 이만큼(px) 넘치는 것은 반올림 오차로 보고 스크롤 막대를 띄우지 않는다. */
const OVERFLOW_TOLERANCE_PX = 1;

/**
 * 화면 내용의 높이가 바뀔 때마다 메인 프로세스에 알려 창 높이를 맞춘다.
 * 보내는 값은 제목 띠와 테두리, 본문 여백을 더한 창 전체 높이(CSS px)다. 범위 제한은 메인이 한다.
 */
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
      // 스크롤 막대가 없는 폭으로 잰다: 창이 커지는 동안 뜬 막대가 폭을 줄이면 글이 더 접혀, 들어갈 화면에도 막대가 남는다.
      const scrollTop = body.scrollTop;
      body.style.overflowY = 'hidden';
      const contentHeight = content.getBoundingClientRect().height;
      const style = getComputedStyle(body);
      const padding = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
      // 지금 창에 다 들어가지 않을 때만 막대를 둔다(panel.css의 overflow-y: auto).
      if (contentHeight + padding > body.clientHeight + OVERFLOW_TOLERANCE_PX) {
        body.style.overflowY = '';
        // 재는 동안 내용이 짧아져 밀린 자리를 되돌린다.
        if (body.scrollTop !== scrollTop) body.scrollTop = scrollTop;
      }
      // 아직 화면이 그려지지 않았으면 기다린다.
      if (contentHeight <= 0) return;
      const total = panelHeightFor({
        frameHeight: frame.getBoundingClientRect().height,
        bodyHeight: body.getBoundingClientRect().height,
        paddingHeight: padding,
        contentHeight,
        dialogNeed,
      });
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
    // 창 크기가 바뀌면 막대가 필요한지 다시 본다.
    observer.observe(body);
    window.addEventListener(DIALOG_HEIGHT_EVENT, onDialogHeight);
    measure();
    return () => {
      observer.disconnect();
      body.style.overflowY = '';
      window.removeEventListener(DIALOG_HEIGHT_EVENT, onDialogHeight);
    };
  }, [bodyRef, contentRef]);
}
