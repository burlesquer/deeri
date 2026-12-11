import { useState } from 'react';
import { NEEDS_OWN_BALANCE_NOTICE } from '../../../../common/welfare-access';
import { Notice } from '../../../shared/ui/Notice';
import { tabId, tabPanelId, Tabs, type TabItem } from '../../../shared/ui/Tabs';
import type { ScreenProps } from '../../router';
import { CollectStatusTab } from './CollectStatusTab';
import { CreditTab } from './CreditTab';
import { MembersTab } from './MembersTab';
import { TokenTab } from './TokenTab';
import { useWelfare } from './welfare-context';
import './welfare-manage.css';

type AdminTab = 'members' | 'credit' | 'token' | 'collect';

/** 관리자 설정 (복후비 관리자만): 팀원 관리 / 크레딧 관리 / 토큰 관리 / 수집 상태 */
export function AdminScreen({ notice }: ScreenProps) {
  const { overview } = useWelfare();
  // 전월 잔액 때문에 이리로 돌려보내진 경우에도 바로 기입할 수 있도록 팀원 관리가 먼저 열린다.
  const [tab, setTab] = useState<AdminTab>('members');

  const tabs: readonly TabItem<AdminTab>[] = [
    { id: 'members', label: '팀원 관리', alert: overview.badges.members ? '전월 잔액을 입력하지 않은 팀원이 있습니다' : null },
    { id: 'credit', label: '크레딧 관리' },
    { id: 'token', label: '토큰 관리' },
    { id: 'collect', label: '수집 상태' },
  ];
  // 내 잔액이 아직 없으면(사용내역과 알림이 잠겨 있다) 풀릴 때까지 알려 준다. 넣고 나면 사라진다.
  const shownNotice = !overview.balanceReady ? NEEDS_OWN_BALANCE_NOTICE : notice === NEEDS_OWN_BALANCE_NOTICE ? null : notice;

  return (
    <div className="stack stack-tight">
      {shownNotice && <Notice>{shownNotice}</Notice>}
      <Tabs label="관리자 설정" tabs={tabs} value={tab} onChange={setTab} />
      <div role="tabpanel" id={tabPanelId(tab)} aria-labelledby={tabId(tab)}>
        {tab === 'members' && <MembersTab />}
        {tab === 'credit' && <CreditTab />}
        {tab === 'token' && <TokenTab />}
        {tab === 'collect' && <CollectStatusTab />}
      </div>
    </div>
  );
}
