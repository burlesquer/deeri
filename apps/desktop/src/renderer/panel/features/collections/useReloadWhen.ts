import { useEffect, useRef } from 'react';

/** signal이 바뀌면 다시 불러온다. 처음 그릴 때는 화면이 스스로 불러오므로 부르지 않는다. */
export function useReloadWhen(signal: string, reload: () => void): void {
  const seen = useRef(signal);
  const latest = useRef(reload);
  latest.current = reload;
  useEffect(() => {
    if (seen.current === signal) return;
    seen.current = signal;
    latest.current();
  }, [signal]);
}
