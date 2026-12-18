import { useCallback, useEffect, useState } from 'react';
import { usePanelHidden } from './usePanelVisibility';

/** 한 일의 결과를 보여 주는 시간 */
export const FLEETING_TEXT_MS = 5_000;

/**
 * 방금 한 일의 결과 한 줄 (예: "저장했습니다."). 잠시 뒤에 저절로 사라지고, 패널을 닫아도 사라진다:
 * 패널은 닫아도 숨겨질 뿐이라, 지우지 않으면 다시 열었을 때 지난 이야기가 남아 있다.
 */
export function useFleetingText(): [text: string | null, show: (text: string | null) => void] {
  // 같은 글을 다시 보여 줘도 시간을 새로 재도록 객체로 둔다.
  const [shown, setShown] = useState<{ text: string } | null>(null);
  const show = useCallback((text: string | null) => setShown(text === null ? null : { text }), []);
  usePanelHidden(() => setShown(null));
  useEffect(() => {
    if (shown === null) return;
    const timer = window.setTimeout(() => setShown(null), FLEETING_TEXT_MS);
    return () => window.clearTimeout(timer);
  }, [shown]);
  return [shown?.text ?? null, show];
}
