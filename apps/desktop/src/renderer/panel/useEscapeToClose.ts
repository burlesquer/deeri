import { useEffect } from 'react';
import { shouldCloseOnEscape } from './escape-close';

/** 패널 어느 화면에서든 Esc를 누르면 창을 닫는다(제목 띠의 X와 같다). */
export function useEscapeToClose(): void {
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const context = {
        key: event.key,
        defaultPrevented: event.defaultPrevented,
        isComposing: event.isComposing,
        modalOpen: document.querySelector('dialog[open]') !== null,
      };
      if (shouldCloseOnEscape(context)) window.deeri.panel.close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
