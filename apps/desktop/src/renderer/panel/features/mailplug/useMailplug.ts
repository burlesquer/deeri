import { useCallback, useEffect, useRef, useState } from 'react';
import {
  MAILPLUG_ACCOUNT_ROUTE,
  NEEDS_MAILPLUG_ACCOUNT_NOTICE,
  NEEDS_MAILPLUG_REVERIFY_NOTICE,
} from '../../../../common/mailplug-access';
import type { ClientError, ClientErrorCode, Result } from '../../../../common/result';
import { usePanelShown } from '../../../shared/hooks/usePanelShown';
import { useRequest, type RequestState } from '../../../shared/hooks/useRequest';
import type { Navigate } from '../../router';

/** 로그인이 없거나 풀렸거나 로그인 창이 열려 있다는 뜻의 오류: 계정 화면으로 보낸다. 안내가 없으면 계정 화면이 스스로 말한다. */
const LOCKED_NOTICES: Partial<Record<ClientErrorCode, string | undefined>> = {
  MAILPLUG_NOT_VERIFIED: NEEDS_MAILPLUG_ACCOUNT_NOTICE,
  MAILPLUG_EXPIRED: NEEDS_MAILPLUG_REVERIFY_NOTICE,
  MAILPLUG_BUSY: undefined,
};

/** useRequest와 같되, 로그인 문제로 실패하면 계정 화면으로 돌려보낸다. */
export function useMailplugRequest(navigate: Navigate): RequestState {
  const base = useRequest();
  const baseRun = base.run;
  const run = useCallback(
    <T,>(call: () => Promise<Result<T>>): Promise<T | null> =>
      baseRun(async () => {
        const result = await call();
        if (!result.ok && result.error.code in LOCKED_NOTICES) navigate(MAILPLUG_ACCOUNT_ROUTE, LOCKED_NOTICES[result.error.code]);
        return result;
      }),
    [baseRun, navigate],
  );
  return { ...base, run };
}

export interface MailplugLoad<T> {
  data: T | null;
  loading: boolean;
  error: ClientError | null;
  reload(): void;
}

/**
 * 화면이 열릴 때, key가 바뀔 때, 패널을 다시 열 때, 그리고 메인 프로세스가 새 자료를 받았다고 알릴 때(mailplug:changed) 불러온다.
 * 늦게 도착한 이전 응답은 버리고, 새 key의 자료가 오기 전까지는 이전 자료를 보여 주지 않는다.
 */
export function useMailplugLoad<T>(navigate: Navigate, fetcher: () => Promise<Result<T>>, key: string): MailplugLoad<T> {
  const { run, busy, error } = useMailplugRequest(navigate);
  const [state, setState] = useState<{ key: string; data: T } | null>(null);
  const latestFetcher = useRef(fetcher);
  latestFetcher.current = fetcher;
  const latestKey = useRef(key);
  latestKey.current = key;
  /** 겹쳐 나간 요청 가운데 마지막 것의 답만 쓴다. */
  const sequence = useRef(0);

  const load = useCallback(async (): Promise<void> => {
    const asked = latestKey.current;
    sequence.current += 1;
    const mine = sequence.current;
    const loaded = await run(() => latestFetcher.current());
    if (loaded !== null && latestKey.current === asked && sequence.current === mine) setState({ key: asked, data: loaded });
  }, [run]);

  useEffect(() => {
    void load();
  }, [load, key]);
  usePanelShown(() => void load());
  useEffect(() => window.deeri.mailplug.onChanged(() => void load()), [load]);

  return { data: state?.key === key ? state.data : null, loading: busy, error, reload: () => void load() };
}
