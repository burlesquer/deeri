import { useState } from 'react';
import { tabId, tabPanelId, Tabs, type TabItem } from '../../../shared/ui/Tabs';
import type { ScreenProps } from '../../router';
import { ApplyTab } from './ApplyTab';
import { StatusTab } from './StatusTab';
import '../welfare/welfare.css';
import '../welfare/welfare-manage.css';
import './mailplug.css';

type LeaveTab = 'status' | 'apply';
const TABS: readonly TabItem<LeaveTab>[] = [
  { id: 'status', label: '현황' },
  { id: 'apply', label: '신청' },
];

/** 연차: 현황(남은 연차와 팀 달력)과 신청(내 신청 목록, 새 신청) */
export function LeaveScreen({ navigate }: ScreenProps) {
  const [tab, setTab] = useState<LeaveTab>('status');
  return (
    <div className="stack stack-tight">
      <Tabs label="연차" tabs={TABS} value={tab} onChange={setTab} columns={2} />
      <div role="tabpanel" id={tabPanelId(tab)} aria-labelledby={tabId(tab)}>
        {tab === 'status' ? <StatusTab navigate={navigate} /> : <ApplyTab navigate={navigate} />}
      </div>
    </div>
  );
}
