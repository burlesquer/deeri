import { useEffect, type RefObject } from 'react';
import { DIALOG_HEIGHT_EVENT } from '../shared/ui/dialog-height';
import { PANEL_MAX_HEIGHT } from './features/team/team-layout';
import { panelHeightFor } from './panel-height';

/** 이만큼(px) 넘치는 것은 반올림 오차로 보고 스크롤 막대를 띄우지 않는다. */
const OVERFLOW_TOLERANCE_PX = 1;
/**
 * 창 높이를 맞춰 달라고 한 뒤 이만큼(ms) 기다려도 내용이 넘쳐 있으면 그때 스크롤 막대를 띄운다.
 * 창은 한 박자 늦게 따라온다: 기다리지 않으면 더 긴 화면으로 넘어갈 때마다 막대가 잠깐 떴다 사라진다.
 */
const FIT_SETTLE_MS = 150;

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
    let settle: ReturnType<typeof setTimeout> | null = null;

    const measure = (): void => {
      // 스크롤 막대가 없는 폭으로 잰다: 창이 커지는 동안 뜬 막대가 폭을 줄이면 글이 더 접혀, 들어갈 화면에도 막대가 남는다.
      const scrollTop = body.scrollTop;
      body.style.overflowY = 'hidden';
      const contentHeight = content.getBoundingClientRect().height;
      const style = getComputedStyle(body);
      const padding = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
      const overflowing = contentHeight + padding > body.clientHeight + OVERFLOW_TOLERANCE_PX;
      const showBar = (): void => {
        body.style.overflowY = '';
        // 재는 동안 내용이 짧아져 밀린 자리를 되돌린다.
        if (body.scrollTop !== scrollTop) body.scrollTop = scrollTop;
      };
      // 아직 화면이 그려지지 않았으면 기다린다.
      if (contentHeight <= 0) return;
      const total = panelHeightFor({
        frameHeight: frame.getBoundingClientRect().height,
        bodyHeight: body.getBoundingClientRect().height,
        paddingHeight: padding,
        contentHeight,
        dialogNeed,
      });
      if (total === last) {
        // 이미 이 높이로 맞춰 달라고 했는데도 넘친다: 창이 더 커질 수 없다. 막대를 둔다(panel.css의 overflow-y: auto).
        if (overflowing) showBar();
        return;
      }
      last = total;
      window.deeri.panel.fitHeight(total);
      // 창이 커질 수 없는 높이면 기다릴 것 없이 막대를 둔다. 아니면 창이 따라온 뒤에 다시 본다.
      if (overflowing && total > PANEL_MAX_HEIGHT) showBar();
      if (settle !== null) clearTimeout(settle);
      settle = setTimeout(() => {
        settle = null;
        measure();
      }, FIT_SETTLE_MS);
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
      if (settle !== null) clearTimeout(settle);
      body.style.overflowY = '';
      window.removeEventListener(DIALOG_HEIGHT_EVENT, onDialogHeight);
    };
  }, [bodyRef, contentRef]);
}
