import type { ParkingRequestDto } from '@deeri/shared';
import { useState } from 'react';
import { ErrorNotice } from '../../../shared/ui/ErrorNotice';
import { Notice } from '../../../shared/ui/Notice';
import type { ScreenProps } from '../../router';
import { ApplyForm } from './ApplyForm';
import { MyRequests } from './MyRequests';
import { emptyApplyForm, formFromRequest, type ApplyFormValues } from './parking-view';
import { useParkingLoad, useParkingScope } from './useParking';
import '../welfare/welfare.css';
import '../welfare/welfare-manage.css';
import '../mailplug/mailplug.css';
import './parking.css';

const FIRST_PAGE = 1;
const APPLIED_NOTICE = '주차 관리자에게 신청했습니다.';

/**
 * 신청: 내 신청 목록과 새 신청. 메일플러그 연차의 「신청」 탭과 같은 짜임이다:
 * 「+ 새 신청」을 누르면 목록 자리에 폼이 열리고, 신청하면 목록(첫 쪽)으로 돌아온다.
 */
export function ParkingApplyScreen({ navigate, user, notice }: ScreenProps) {
  const scope = useParkingScope('parking-apply', user, navigate);
  // 열려 있는 새 신청 폼의 처음 값. null이면 목록을 보여 준다.
  const [writing, setWriting] = useState<ApplyFormValues | null>(null);
  const [page, setPage] = useState(FIRST_PAGE);
  const [done, setDone] = useState<string | null>(null);
  // 폼에서 고를 할인권과 남은 수량. 받기 전에는 새 신청을 열 수 없다.
  const status = useParkingLoad(scope, () => window.deeri.parking.status({ force: false }), 'status');

  if (writing) {
    return (
      <ApplyForm
        scope={scope}
        initial={writing}
        coupons={status.data?.coupons ?? []}
        onClose={() => setWriting(null)}
        onDone={() => {
          setWriting(null);
          setPage(FIRST_PAGE);
          setDone(APPLIED_NOTICE);
        }}
      />
    );
  }

  const write = (initial: ApplyFormValues): void => {
    setDone(null);
    setWriting(initial);
  };

  return (
    <div className="stack stack-tight">
      {notice && <Notice>{notice}</Notice>}
      <ErrorNotice error={status.error} />
      <MyRequests
        scope={scope}
        page={page}
        onPage={setPage}
        notice={done}
        canWrite={status.data !== null}
        onWrite={() => write(emptyApplyForm(user))}
        onReapply={(request: ParkingRequestDto) => write(formFromRequest(request))}
      />
    </div>
  );
}
