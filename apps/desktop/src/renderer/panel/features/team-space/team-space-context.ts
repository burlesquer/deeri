import { createContext, useCallback, useContext } from 'react';
import type { ClientErrorCode, Result } from '../../../../common/result';
import { useLoad, type LoadOptions, type LoadState } from '../../../shared/hooks/useLoad';
import { useRequest, type RequestState } from '../../../shared/hooks/useRequest';

export interface TeamSpaceContextValue {
  /** 요청이 팀이 없어 실패했으면 팀원 화면으로 보낸다. 화면을 옮겼으면 true */
  reportError(code: ClientErrorCode): boolean;
}

export const TeamSpaceContext = createContext<TeamSpaceContextValue | null>(null);

function useTeamSpace(): TeamSpaceContextValue {
  const value = useContext(TeamSpaceContext);
  if (!value) throw new Error('팀 게시판·일정 화면은 TeamSpaceGate 안에서만 쓸 수 있습니다.');
  return value;
}

/** useRequest와 같되, 팀이 없어 실패하면 팀원 화면으로 돌려보낸다. */
export function useTeamSpaceRequest(): RequestState {
  const base = useRequest();
  const { reportError } = useTeamSpace();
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

/** 화면이 열릴 때 한 번 불러오고, 패널을 다시 열 때마다 새로 불러온다. (팀 자산의 useAssetsLoad와 같다) */
export function useTeamSpaceLoad<T>(
  fetcher: () => Promise<Result<T>>,
  key: string = '',
  options: LoadOptions = {},
): LoadState<T> {
  return useLoad(useTeamSpaceRequest(), fetcher, key, options);
}
