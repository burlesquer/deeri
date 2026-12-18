import { useCallback, useEffect, useRef, useState } from 'react';
import type { ClientError, Result } from '../../../common/result';
import { createLoadGate } from './load-gate';
import { usePanelShown } from './usePanelShown';
import type { RequestState } from './useRequest';

export interface LoadState<T> {
  data: T | null;
  /** 처음 불러오는 중이거나 다시 불러오는 중 */
  loading: boolean;
  error: ClientError | null;
  reload(): void;
  /** 저장 응답처럼 이미 받은 새 값으로 바꿔 둔다. */
  setData(data: T): void;
}

export interface LoadOptions {
  /** 패널을 다시 열 때마다 새로 불러올지. 큰 자료는 false로 끈다. 기본은 true */
  refreshOnShown?: boolean;
}

/**
 * 화면이 열릴 때 한 번 불러오고, 패널을 다시 열 때마다 새로 불러온다.
 * 요청은 건네받은 request로 보낸다(권한 오류를 다른 화면으로 돌려보내는 등의 처리는 그쪽이 맡는다).
 * fetcher는 key가 바뀔 때만 새로 쓰인다(달을 넘길 때 등). 늦게 도착한 이전 응답은 버린다.
 */
export function useLoad<T>(
  request: Pick<RequestState, 'run' | 'busy' | 'error'>,
  fetcher: () => Promise<Result<T>>,
  key: string = '',
  options: LoadOptions = {},
): LoadState<T> {
  const refreshOnShown = options.refreshOnShown ?? true;
  const { run, busy, error } = request;
  const [state, setState] = useState<{ key: string; data: T } | null>(null);
  const latestFetcher = useRef(fetcher);
  latestFetcher.current = fetcher;
  const latestKey = useRef(key);
  latestKey.current = key;

  const [gate] = useState(createLoadGate);

  const load = useCallback(async (): Promise<void> => {
    const asked = latestKey.current;
    const isFresh = gate.ask(asked);
    const loaded = await run(async (): Promise<Result<T | null>> => {
      const result = await latestFetcher.current();
      // 이미 지나간 요청은 실패했어도 지금 화면에 오류를 띄우지 않는다.
      return isFresh(latestKey.current) ? result : { ok: true, data: null };
    });
    if (loaded !== null && isFresh(latestKey.current)) setState({ key: asked, data: loaded });
  }, [run, gate]);

  useEffect(() => {
    void load();
  }, [load, key]);
  usePanelShown(() => {
    if (refreshOnShown) void load();
  });

  const setData = useCallback(
    (data: T): void => {
      gate.supersede();
      setState({ key: latestKey.current, data });
    },
    [gate],
  );

  return {
    // 다른 key의 자료를 잠깐이라도 지금 것처럼 보여 주지 않는다.
    data: state?.key === key ? state.data : null,
    loading: busy,
    error,
    reload: () => void load(),
    setData,
  };
}
