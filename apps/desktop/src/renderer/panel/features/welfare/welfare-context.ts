import type { WelfareOverviewDto } from '@deeri/shared';
import { createContext, useCallback, useContext } from 'react';
import type { ClientErrorCode, Result } from '../../../../common/result';
import { useLoad, type LoadOptions, type LoadState } from '../../../shared/hooks/useLoad';
import { useRequest, type RequestState } from '../../../shared/hooks/useRequest';

export interface WelfareContextValue {
  /** 메뉴 잠금과 느낌표에 쓰는 요약. 관문(WelfareGate)이 받아 둔 최신 값 */
  overview: WelfareOverviewDto;
  /**
   * 요청이 권한 문제로 실패했으면(팀 없음, 미인증, 전월 잔액 미입력, 관리자 아님) 알맞은 화면으로 보낸다.
   * 화면을 옮겼으면 true
   */
  reportError(code: ClientErrorCode): boolean;
  /** 복후비 상태를 바꿨음을 알린다: 펫 메뉴와 이 창의 요약이 새로 맞춰진다. */
  changed(): void;
}

export const WelfareContext = createContext<WelfareContextValue | null>(null);

export function useWelfare(): WelfareContextValue {
  const value = useContext(WelfareContext);
  if (!value) throw new Error('복리후생비 화면은 WelfareGate 안에서만 쓸 수 있습니다.');
  return value;
}

/** useRequest와 같되, 권한 문제로 실패하면 알맞은 화면으로 돌려보낸다. */
export function useWelfareRequest(): RequestState {
  const base = useRequest();
  const { reportError } = useWelfare();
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

export type { LoadState } from '../../../shared/hooks/useLoad';

/**
 * 화면이 열릴 때 한 번 불러오고, 패널을 다시 열 때마다 새로 불러온다(큰 자료는 refreshOnShown: false로 끈다).
 * 권한 문제로 실패하면 알맞은 화면으로 돌려보낸다. 동작은 shared/hooks/useLoad와 같다.
 */
export function useWelfareLoad<T>(
  fetcher: () => Promise<Result<T>>,
  key: string = '',
  options: LoadOptions = {},
): LoadState<T> {
  return useLoad(useWelfareRequest(), fetcher, key, options);
}
