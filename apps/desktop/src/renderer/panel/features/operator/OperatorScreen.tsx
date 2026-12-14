import type { UserDto } from '@deeri/shared';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { operatorErrorFallback, resolveOperatorRoute } from '../../../../common/operator-access';
import type { Result } from '../../../../common/result';
import { useLoad, type LoadOptions, type LoadState } from '../../../shared/hooks/useLoad';
import { useRequest, type RequestState } from '../../../shared/hooks/useRequest';
import { tabId, tabPanelId, Tabs } from '../../../shared/ui/Tabs';
import type { Navigate } from '../../router';
import { InboxTab } from './InboxTab';
import { NoticesTab } from './NoticesTab';
import { StatusTab } from './StatusTab';
import '../team/team.css';
import '../welfare/welfare.css';
import '../team-space/team-space.css';
import '../support/support.css';

const NavigateContext = createContext<Navigate | null>(null);

/** useRequest와 같되, 서버가 운영자가 아니라고 답하면 내 정보로 돌려보낸다. (팀 게시판의 useTeamSpaceRequest와 같은 방식) */
export function useOperatorRequest(): RequestState {
  const base = useRequest();
  const navigate = useContext(NavigateContext);
  const baseRun = base.run;
  const run = useCallback(
    <T,>(call: () => Promise<Result<T>>): Promise<T | null> =>
      baseRun(async () => {
        const result = await call();
        const fallback = result.ok ? null : operatorErrorFallback(result.error.code);
        if (fallback) navigate?.(fallback.route, fallback.notice ?? undefined);
        return result;
      }),
    [baseRun, navigate],
  );
  return { ...base, run };
}

export function useOperatorLoad<T>(fetcher: () => Promise<Result<T>>, key: string = '', options: LoadOptions = {}): LoadState<T> {
  return useLoad(useOperatorRequest(), fetcher, key, options);
}

const TABS = ['notices', 'inbox', 'status'] as const;
type OperatorTab = (typeof TABS)[number];
const LABELS: Readonly<Record<OperatorTab, string>> = { notices: '공지', inbox: '의견함', status: '현황' };

export interface OperatorScreenProps {
  user: UserDto;
  navigate: Navigate;
}

/**
 * 운영: 공지 / 의견함 / 현황. 운영자에게만 열린다: 메인 프로세스와 같은 규칙(resolveOperatorRoute)을 여기서도 지키고,
 * 화면 안의 요청이 거절돼도 내 정보로 돌려보낸다. 실제 권한은 서버가 요청마다 확인한다.
 */
export function OperatorScreen({ user, navigate }: OperatorScreenProps) {
  const target = resolveOperatorRoute('operator', user.operator);
  const redirect = target.route === 'operator' ? null : target;
  const redirectRoute = redirect?.route;
  const redirectNotice = redirect?.notice;
  useEffect(() => {
    if (redirectRoute) navigate(redirectRoute, redirectNotice ?? undefined);
  }, [redirectRoute, redirectNotice, navigate]);

  const [tab, setTab] = useState<OperatorTab>('notices');
  /** 의견함에 새 의견이나 새 글이 있는 타래 수. 의견함이 목록을 받을 때마다 알려 준다. */
  const [newCount, setNewCount] = useState(0);
  // 의견함을 열기 전에도 탭에 느낌표를 붙일 수 있게, 들어올 때 첫 쪽을 한 번 받아 수만 쓴다.
  useEffect(() => {
    if (redirectRoute) return;
    let active = true;
    window.deeri.operator.feedback({ page: 1 }).then(
      (result) => active && result.ok && setNewCount(result.data.newCount),
      () => undefined,
    );
    return () => {
      active = false;
    };
  }, [redirectRoute]);

  const tabs = useMemo(
    () =>
      TABS.map((id) => ({
        id,
        label: LABELS[id],
        alert: id === 'inbox' && newCount > 0 ? `새 의견이나 새 글 ${newCount}개` : null,
      })),
    [newCount],
  );

  if (redirect) return null;
  return (
    <NavigateContext.Provider value={navigate}>
      <div className="stack">
        <Tabs label="운영 구역" tabs={tabs} value={tab} onChange={setTab} />
        <div role="tabpanel" id={tabPanelId(tab)} aria-labelledby={tabId(tab)}>
          {tab === 'notices' && <NoticesTab />}
          {tab === 'inbox' && <InboxTab onCounts={setNewCount} />}
          {tab === 'status' && <StatusTab />}
        </div>
      </div>
    </NavigateContext.Provider>
  );
}
