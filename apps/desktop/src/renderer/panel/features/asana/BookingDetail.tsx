import type { ReactNode } from 'react';
import type { AsanaBooking } from '../../../../common/asana';
import { repeatLabel } from '../../../../common/asana-repeat';
import { PixelIcon } from '../../../shared/sprite/PixelIcon';
import { attendeeSummary } from './my-meetings';
import { RepeatIcon } from './RepeatIcon';

export interface BookingDetailProps {
  booking: AsanaBooking;
  /** 둘째 줄: 언제 어디서. 층 화면은 날짜를 빼고, 내 회의는 날짜부터 적는다. */
  where: string;
  onClose: () => void;
  /** 같은 시간에 먼저 잡혀 있어 이 회의를 가린 회의의 제목. 없으면 null */
  overTitle?: string | null;
  /** 마지막 줄 오른쪽에 놓을 버튼들(층 화면의 수정·삭제) */
  actions?: ReactNode;
}

/** 회의 하나의 내용: 제목, 언제 어디서, 담당자, 참석자. 층 타임테이블과 내 회의가 같이 쓴다. 높이는 내용과 상관없이 같다. */
export function BookingDetail({ booking, where, onClose, overTitle = null, actions }: BookingDetailProps) {
  const overNote = overTitle ? `「${overTitle}」가 먼저 잡혀 있습니다` : null;
  return (
    <section className="asana-detail" aria-label="회의 내용">
      <div className="asana-detail-head">
        <p className="asana-ellipsis">{booking.title}</p>
        {booking.planned && <span className="asana-detail-tag">반복 예정</span>}
        {overNote && (
          <span className="asana-detail-tag" data-kind="over" title={overNote}>
            겹침
          </span>
        )}
        <button type="button" className="pager-btn" aria-label="내용 닫기" onClick={onClose}>
          <PixelIcon name="close" scale={1} />
        </button>
      </div>
      <p className="welfare-small asana-ellipsis">{where}</p>
      {/* 반복과 겹침은 있던 줄의 오른쪽에 적는다: 줄 수가 늘지 않아 높이가 그대로다. */}
      <div className="asana-detail-line">
        <p className="welfare-small asana-ellipsis">
          담당자 {booking.ownerName}
          {booking.mine ? ' (나)' : ''}
          {overNote ? ` · ${overNote}` : ''}
        </p>
        {booking.repeat && (
          <span className="asana-detail-repeat">
            <RepeatIcon />
            {repeatLabel(booking.repeat, booking.day)} 반복
          </span>
        )}
      </div>
      <div className="asana-detail-foot">
        <p className="welfare-small asana-ellipsis">참석자 {attendeeSummary(booking)}</p>
        {actions && <div className="asana-detail-actions">{actions}</div>}
      </div>
    </section>
  );
}
