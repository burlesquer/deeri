import type { AssetOverviewDto } from '@deeri/shared';
import { createContext, useCallback, useContext } from 'react';
import type { ClientErrorCode, Result } from '../../../../common/result';
import { useLoad, type LoadOptions, type LoadState } from '../../../shared/hooks/useLoad';
import { useRequest, type RequestState } from '../../../shared/hooks/useRequest';

export interface AssetsContextValue {
  /** 취합 카드와 자산 폼에 쓰는 요약. 관문(AssetsGate)이 받아 둔 최신 값 */
  overview: AssetOverviewDto;
  /** 서명의 응답처럼 이미 받은 새 요약으로 바꿔 둔다. */
  setOverview(overview: AssetOverviewDto): void;
  /**
   * 요청이 팀이 없어 실패했으면 팀 관리로, 자산 관리자가 아니라서 실패했으면 현황으로 보낸다.
   * 화면을 옮겼으면 true
   */
  reportError(code: ClientErrorCode): boolean;
  /** 화면이 서버보다 먼저 기한을 넘겼음을 알린다: 펫 메뉴와 이 창의 요약이 새로 맞춰진다. */
  changed(): void;
}

export const AssetsContext = createContext<AssetsContextValue | null>(null);

export function useAssets(): AssetsContextValue {
  const value = useContext(AssetsContext);
  if (!value) throw new Error('자산 화면은 AssetsGate 안에서만 쓸 수 있습니다.');
  return value;
}

/** useRequest와 같되, 권한이 없어 실패하면 열 수 있는 화면으로 돌려보낸다. */
export function useAssetsRequest(): RequestState {
  const base = useRequest();
  const { reportError } = useAssets();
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

/** 화면이 열릴 때 한 번 불러오고, 패널을 다시 열 때마다 새로 불러온다. (복후비의 useWelfareLoad와 같다) */
export function useAssetsLoad<T>(
  fetcher: () => Promise<Result<T>>,
  key: string = '',
  options: LoadOptions = {},
): LoadState<T> {
  return useLoad(useAssetsRequest(), fetcher, key, options);
}
