import { useState } from 'react';
import { usePanelReopened } from '../../../shared/hooks/usePanelVisibility';
import { Notice } from '../../../shared/ui/Notice';
import { tabId, tabPanelId, Tabs, type TabItem } from '../../../shared/ui/Tabs';
import type { ScreenProps } from '../../router';
import { CalendarTab } from './CalendarTab';
import { CaptureTab } from './CaptureTab';
import { defaultPeriod, kstToday, type Period } from './dates';
import { SummaryTab } from './SummaryTab';
import { TransactionsTab } from './TransactionsTab';
import { useWelfare } from './welfare-context';

type UsageTab = 'transactions' | 'summary' | 'calendar' | 'capture';

/** 사용내역: 결제내역 / 이번달 요약 / 캘린더 / 캡처 */
export function UsageScreen({ notice, navigate }: ScreenProps) {
  const { overview } = useWelfare();
  const [tab, setTab] = useState<UsageTab>('transactions');
  // 따로 고른 조회 기간은 한 번만 쓴다: 이 화면을 떠나면(상태가 사라진다) 기본값으로 돌아가고,
  // 패널을 숨기거나 닫았다가 다시 열어도 기본값(이번 달 1일 ~ 오늘)으로 돌아간다.
  const [period, setPeriod] = useState<Period>(() => defaultPeriod(kstToday()));
  usePanelReopened(() => setPeriod(defaultPeriod(kstToday())));

  const tabs: readonly TabItem<UsageTab>[] = [
    { id: 'transactions', label: '결제내역', alert: overview.badges.transactions ? '확인하지 않은 신규 내역이 있습니다' : null },
    { id: 'summary', label: '이번달 요약' },
    { id: 'calendar', label: '캘린더' },
    { id: 'capture', label: '캡처', alert: overview.badges.capture ? '서명하지 않은 캡처가 있습니다' : null },
  ];

  return (
    <div className="stack stack-tight">
      {notice && <Notice>{notice}</Notice>}
      <Tabs label="사용내역" tabs={tabs} value={tab} onChange={setTab} />
      <div role="tabpanel" id={tabPanelId(tab)} aria-labelledby={tabId(tab)}>
        {tab === 'transactions' && <TransactionsTab period={period} onPeriod={setPeriod} />}
        {tab === 'summary' && <SummaryTab />}
        {tab === 'calendar' && <CalendarTab />}
        {tab === 'capture' && <CaptureTab onAccount={() => navigate('welfare-account')} />}
      </div>
    </div>
  );
}
