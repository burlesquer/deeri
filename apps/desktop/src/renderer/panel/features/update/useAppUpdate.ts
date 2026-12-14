import { useEffect, useState } from 'react';
import type { AppUpdateState } from '../../../../common/app-update';

/** 앱 업데이트 상태(지금 버전, 새 버전, 지난 버전들). 받기 전에는 null. 업데이트 화면과 앱 정보 탭이 함께 쓴다. */
export function useAppUpdate(): AppUpdateState | null {
  const [state, setState] = useState<AppUpdateState | null>(null);
  useEffect(() => {
    let active = true;
    const apply = (next: AppUpdateState): void => {
      if (active) setState(next);
    };
    const unsubscribe = window.deeri.update.onChanged(apply);
    window.deeri.update.get().then(apply, () => undefined);
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);
  return state;
}
