import { createContext, useCallback, useContext, useEffect, useRef } from 'react';
import type { ClientErrorCode, Result } from '../../../../common/result';
import { useLoad, type LoadOptions, type LoadState } from '../../../shared/hooks/useLoad';
import { useRequest, type RequestState } from '../../../shared/hooks/useRequest';

export interface WeeklyReportContextValue {
  /** 팀이 없거나 관리자가 아니라서 실패했으면 열 수 있는 화면으로 보낸다. 화면을 옮겼으면 true */
  reportError(code: ClientErrorCode): boolean;
}

export const WeeklyReportContext = createContext<WeeklyReportContextValue | null>(null);

function useWeeklyReport(): WeeklyReportContextValue {
  const value = useContext(WeeklyReportContext);
  if (!value) throw new Error('주간보고서 화면은 WeeklyReportGate 안에서만 쓸 수 있습니다.');
  return value;
}

/** useRequest와 같되, 권한이 없어 실패하면 열 수 있는 화면으로 돌려보낸다. */
export function useWeeklyRequest(): RequestState {
  const base = useRequest();
  const { reportError } = useWeeklyReport();
  const baseRun = base.run;

  const run = useCallback(
    <T,>(call: () => Promise<Result<T>>): Promise<T | null> =>
      baseRun(async () => {
        const result = await call();
        if (!result.ok) reportError(result.error.code);
        return result;
      }),
    [baseRun, reportError],
  );

  return { ...base, run };
}

/** 화면이 열릴 때, 패널을 다시 열 때, 주간보고서의 무언가가 바뀌었다는 방송을 받을 때 불러온다. */
export function useWeeklyLoad<T>(
  fetcher: () => Promise<Result<T>>,
  key: string = '',
  options: LoadOptions = {},
): LoadState<T> {
  const state = useLoad(useWeeklyRequest(), fetcher, key, options);
  const latestReload = useRef(state.reload);
  latestReload.current = state.reload;
  useEffect(() => window.deeri.weeklyReport.onChanged(() => latestReload.current()), []);
  return state;
}
