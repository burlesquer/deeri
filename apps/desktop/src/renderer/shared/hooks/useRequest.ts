import { useCallback, useEffect, useRef, useState } from 'react';
import { NETWORK_ERROR_MESSAGE, type ClientError, type Result } from '../../../common/result';

export interface RequestState {
  /** 요청이 진행 중이면 true: 폼을 잠그는 데 쓴다. */
  busy: boolean;
  error: ClientError | null;
  /** 성공하면 data, 실패하면 null을 돌려주고 error를 채운다. */
  run<T>(call: () => Promise<Result<T>>): Promise<T | null>;
  clearError(): void;
}

const UNKNOWN_FAILURE: ClientError = { code: 'NETWORK', message: NETWORK_ERROR_MESSAGE };

export function useRequest(): RequestState {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ClientError | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const run = useCallback(async <T,>(call: () => Promise<Result<T>>): Promise<T | null> => {
    setBusy(true);
    setError(null);
    // IPC 자체가 실패한 경우도 화면에는 같은 안내로 보여 준다.
    const result = await call().catch((): Result<T> => ({ ok: false, error: UNKNOWN_FAILURE }));
    if (!mounted.current) return result.ok ? result.data : null;
    setBusy(false);
    if (result.ok) return result.data;
    setError(result.error);
    return null;
  }, []);

  const clearError = useCallback(() => setError(null), []);

  return { busy, error, run, clearError };
}
