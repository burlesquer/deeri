import { createContext, useContext, useEffect } from 'react';

type SetPanelTitle = (title: string | null) => void;

export const PanelTitleContext = createContext<SetPanelTitle>(() => undefined);

/** 화면 안에서 다른 보기(취합 목록)로 옮긴 동안 제목 띠의 이름을 바꾼다. 그 보기를 떠나면 화면 이름으로 돌아간다. */
export function usePanelTitle(title: string): void {
  const setTitle = useContext(PanelTitleContext);
  useEffect(() => {
    setTitle(title);
    return () => setTitle(null);
  }, [setTitle, title]);
}
