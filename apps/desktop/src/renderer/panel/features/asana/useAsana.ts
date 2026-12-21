import { useCallback, useEffect, useRef, useState } from 'react';
import { ASANA_ACCOUNT_ROUTE, NEEDS_ASANA_ACCOUNT_NOTICE, NEEDS_ASANA_REVERIFY_NOTICE } from '../../../../common/asana-access';
import type { ClientError, ClientErrorCode, Result } from '../../../../common/result';
import { usePanelShown } from '../../../shared/hooks/usePanelShown';
import { useRequest, type RequestState } from '../../../shared/hooks/useRequest';
import { kstNowMinutes } from '../../../../common/asana-time';
import type { Navigate } from '../../router';

const NOW_TICK_MS = 30_000;

/** 값이 잠잠해진 뒤에야 따라간다: 버튼을 연달아 눌러도 아사나에는 한 번만 묻는다. */
export function useSettled<T>(value: T, delayMs: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(value), delayMs);
    return () => window.clearTimeout(timer);
  }, [value, delayMs]);
  return settled;
}

/** 한국 시간으로 지금이 몇 분째인지. 화면을 켜 두어도 지난 칸과 지금 선이 따라간다. */
export function useKstNowMinutes(): number {
  const [min, setMin] = useState(kstNowMinutes);
  useEffect(() => {
    const timer = window.setInterval(() => setMin(kstNowMinutes()), NOW_TICK_MS);
    return () => window.clearInterval(timer);
  }, []);
  return min;
}

/** 토큰이 없거나 막혔다는 뜻의 오류: 계정 화면으로 보낸다. */
const LOCKED_NOTICES: Partial<Record<ClientErrorCode, string>> = {
  ASANA_NOT_VERIFIED: NEEDS_ASANA_ACCOUNT_NOTICE,
  ASANA_TOKEN_INVALID: NEEDS_ASANA_REVERIFY_NOTICE,
};

/** useRequest와 같되, 토큰 문제로 실패하면 계정 화면으로 돌려보낸다. */
export function useAsanaRequest(navigate: Navigate): RequestState {
  const base = useRequest();
  const baseRun = base.run;
  const run = useCallback(
    <T,>(call: () => Promise<Result<T>>): Promise<T | null> =>
      baseRun(async () => {
        const result = await call();
        const notice = result.ok ? undefined : LOCKED_NOTICES[result.error.code];
        if (notice) navigate(ASANA_ACCOUNT_ROUTE, notice);
        return result;
      }),
    [baseRun, navigate],
  );
  return { ...base, run };
}

export interface AsanaLoad<T> {
  data: T | null;
  loading: boolean;
  error: ClientError | null;
  reload(): void;
  /** 새로 받아 화면에 반영하고 그 자료를 돌려준다. 실패했거나 그사이 다른 자료를 보게 됐으면 null */
  refresh(): Promise<T | null>;
}

/**
 * 화면이 열릴 때와 key가 바뀔 때, 패널을 다시 열 때 불러온다. 늦게 도착한 이전 응답은 버린다.
 * 새 key의 자료가 오기 전까지는 이전 자료를 보여 주지 않는다.
 */
export function useAsanaLoad<T>(navigate: Navigate, fetcher: () => Promise<Result<T>>, key: string): AsanaLoad<T> {
  const { run, busy, error } = useAsanaRequest(navigate);
  const [state, setState] = useState<{ key: string; data: T } | null>(null);
  const latestFetcher = useRef(fetcher);
  latestFetcher.current = fetcher;
  const latestKey = useRef(key);
  latestKey.current = key;

  /** 겹쳐 나간 요청 가운데 마지막 것의 답만 쓴다. */
  const sequence = useRef(0);

  const load = useCallback(async (): Promise<T | null> => {
    const asked = latestKey.current;
    sequence.current += 1;
    const mine = sequence.current;
    const loaded = await run(() => latestFetcher.current());
    if (loaded === null || latestKey.current !== asked || sequence.current !== mine) return null;
    setState({ key: asked, data: loaded });
    return loaded;
  }, [run]);

  useEffect(() => {
    void load();
  }, [load, key]);
  usePanelShown(() => void load());

  return { data: state?.key === key ? state.data : null, loading: busy, error, reload: () => void load(), refresh: load };
}
