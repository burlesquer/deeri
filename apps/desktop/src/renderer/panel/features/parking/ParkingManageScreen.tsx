import { useState } from 'react';
import { ErrorNotice } from '../../../shared/ui/ErrorNotice';
import { Notice } from '../../../shared/ui/Notice';
import { tabId, tabPanelId, Tabs, type TabItem } from '../../../shared/ui/Tabs';
import type { ScreenProps } from '../../router';
import { CouponStatus } from './CouponStatus';
import { RequestList } from './RequestList';
import { useParkingLoad, useParkingScope, type ParkingScope } from './useParking';
import '../welfare/welfare.css';
import '../welfare/welfare-manage.css';
import '../mailplug/mailplug.css';
import './parking.css';

type ManageTab = 'status' | 'pending' | 'done';

const PENDING_ALERT = '승인을 기다리는 신청이 있습니다';

/** 주차 관리자의 관리 화면: 현황에 더해 승인 대기와 처리 내역 */
function ManagerTabs({ scope }: { scope: ParkingScope }) {
  const [tab, setTab] = useState<ManageTab>('status');
  // 승인 대기 건수(탭의 숫자와 느낌표). 신청이 들어오거나 처리되면 메인 프로세스가 알려 와 다시 받는다.
  const overview = useParkingLoad(scope, () => window.deeri.parking.overview(), 'overview');
  const pending = overview.data?.pendingCount ?? 0;

  const tabs: readonly TabItem<ManageTab>[] = [
    { id: 'status', label: '현황' },
    { id: 'pending', label: pending > 0 ? `승인 대기 ${pending}` : '승인 대기', alert: pending > 0 ? PENDING_ALERT : null },
    { id: 'done', label: '처리 내역' },
  ];

  return (
    <>
      <Tabs label="주차 관리" tabs={tabs} value={tab} onChange={setTab} columns={3} />
      <ErrorNotice error={overview.error} />
      <div role="tabpanel" id={tabPanelId(tab)} aria-labelledby={tabId(tab)}>
        {tab === 'status' ? (
          <CouponStatus scope={scope} />
        ) : (
          // 탭을 바꾸면 첫 쪽부터 다시 본다.
          <RequestList key={tab} scope={scope} state={tab} onDecided={overview.reload} />
        )}
      </div>
    </>
  );
}

/** 관리: 팀원은 할인권 현황만 보고, 주차 관리자는 신청을 승인 · 반려한다. */
export function ParkingManageScreen({ navigate, user, notice }: ScreenProps) {
  const scope = useParkingScope('parking-manage', user, navigate);
  return (
    <div className="stack stack-tight">
      {notice && <Notice>{notice}</Notice>}
      {scope.isManager ? <ManagerTabs scope={scope} /> : <CouponStatus scope={scope} />}
    </div>
  );
}
