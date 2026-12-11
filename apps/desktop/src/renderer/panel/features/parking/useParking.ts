import type { UserDto } from '@deeri/shared';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { parkingErrorFallback } from '../../../../common/parking-access';
import type { ClientError, Result } from '../../../../common/result';
import type { ParkingRoute } from '../../../../common/routes';
import { usePanelShown } from '../../../shared/hooks/usePanelShown';
import { useRequest, type RequestState } from '../../../shared/hooks/useRequest';
import type { Navigate } from '../../router';

/** 주차 화면 하나가 요청을 보낼 때 함께 알아야 하는 것: 어느 화면인지, 주차 관리자인지, 돌려보낼 길 */
export interface ParkingScope {
  navigate: Navigate;
  route: ParkingRoute;
  isManager: boolean;
}

/** 화면이 받은 props로 scope를 만든다. 값이 같으면 같은 객체를 돌려줘 불러오기가 되풀이되지 않게 한다. */
export function useParkingScope(route: ParkingRoute, user: UserDto | null, navigate: Navigate): ParkingScope {
  const isManager = user?.team?.parkingManager ?? false;
  return useMemo(() => ({ navigate, route, isManager }), [navigate, route, isManager]);
}

/** useRequest와 같되, 권한이나 계정 상태가 어긋나 실패하면(팀 없음, 주차 관리자 아님, 인증 풀림) 알맞은 화면으로 돌려보낸다. */
export function useParkingRequest(scope: ParkingScope): RequestState {
  const base = useRequest();
  const baseRun = base.run;
  const { navigate, route, isManager } = scope;
  const run = useCallback(
    <T,>(call: () => Promise<Result<T>>): Promise<T | null> =>
      baseRun(async () => {
        const result = await call();
        if (!result.ok) {
          const target = parkingErrorFallback(result.error.code, route, isManager);
          if (target) navigate(target.route, target.notice ?? undefined);
        }
        return result;
      }),
    [baseRun, navigate, route, isManager],
  );
  return { ...base, run };
}

export interface Outcome<T> {
  data: T | null;
  /** 실패한 이유. IPC 자체가 실패했으면(코드를 모른다) data와 함께 null */
  error: ClientError | null;
}

/** run과 같되 실패한 이유도 바로 돌려준다: 실패한 뒤 무엇을 할지(예: 적용 확인으로 넘기기)를 정하는 데 쓴다. */
export async function runForOutcome<T>(request: Pick<RequestState, 'run'>, call: () => Promise<Result<T>>): Promise<Outcome<T>> {
  const seen: { error: ClientError | null } = { error: null };
  const data = await request.run(async () => {
    const result = await call();
    if (!result.ok) seen.error = result.error;
    return result;
  });
  return { data, error: seen.error };
}

export interface ParkingLoad<T> {
  data: T | null;
  loading: boolean;
  error: ClientError | null;
  reload(): void;
}

/**
 * 화면이 열릴 때, key가 바뀔 때(쪽을 넘길 때), 패널을 다시 열 때, 그리고 메인 프로세스가 주차 상태가 바뀌었다고 알릴 때(parking:changed) 불러온다.
 * 겹쳐 나간 요청은 마지막 것의 답만 쓴다. 새 자료가 올 때까지는 이전 자료를 그대로 보여 줘, 쪽을 넘겨도 목록이 깜빡이지 않는다.
 */
export function useParkingLoad<T>(scope: ParkingScope, fetcher: () => Promise<Result<T>>, key: string): ParkingLoad<T> {
  const { run, busy, error } = useParkingRequest(scope);
  const [data, setData] = useState<T | null>(null);
  const latestFetcher = useRef(fetcher);
  latestFetcher.current = fetcher;
  const sequence = useRef(0);

  const load = useCallback(async (): Promise<void> => {
    sequence.current += 1;
    const mine = sequence.current;
    const loaded = await run(() => latestFetcher.current());
    if (loaded !== null && sequence.current === mine) setData(loaded);
  }, [run]);

  useEffect(() => {
    void load();
  }, [load, key]);
  usePanelShown(() => void load());
  useEffect(() => window.deeri.parking.onChanged(() => void load()), [load]);

  return { data, loading: busy, error, reload: () => void load() };
}
