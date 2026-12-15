import type { ReactNode } from 'react';
import type { AsanaBooking } from '../../../../common/asana';
import { PixelIcon } from '../../../shared/sprite/PixelIcon';
import { attendeeSummary } from './my-meetings';

export interface BookingDetailProps {
  booking: AsanaBooking;
  /** 둘째 줄: 언제 어디서. 층 화면은 날짜를 빼고, 내 회의는 날짜부터 적는다. */
  where: string;
  onClose: () => void;
  /** 마지막 줄 오른쪽에 놓을 버튼들(층 화면의 수정·삭제) */
  actions?: ReactNode;
}

/** 회의 하나의 내용: 제목, 언제 어디서, 담당자, 참석자. 층 타임테이블과 내 회의가 같이 쓴다. 높이는 내용과 상관없이 같다. */
export function BookingDetail({ booking, where, onClose, actions }: BookingDetailProps) {
  return (
    <section className="asana-detail" aria-label="회의 내용">
      <div className="asana-detail-head">
        <p className="asana-ellipsis">{booking.title}</p>
        <button type="button" className="pager-btn" aria-label="내용 닫기" onClick={onClose}>
          <PixelIcon name="close" scale={1} />
        </button>
      </div>
      <p className="welfare-small asana-ellipsis">{where}</p>
      <p className="welfare-small asana-ellipsis">
        담당자 {booking.ownerName}
        {booking.mine ? ' (나)' : ''}
      </p>
      <div className="asana-detail-foot">
        <p className="welfare-small asana-ellipsis">참석자 {attendeeSummary(booking)}</p>
        {actions && <div className="asana-detail-actions">{actions}</div>}
      </div>
    </section>
  );
}
