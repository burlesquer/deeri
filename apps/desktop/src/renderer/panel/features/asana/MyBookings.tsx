import { useState, type CSSProperties } from 'react';
import { floorLabel, type AsanaBooking } from '../../../../common/asana';
import { dayLabel, formatMin, kstToday } from '../../../../common/asana-time';
import { paginate } from '../../../shared/paginate';
import { Button } from '../../../shared/ui/Button';
import { ListHead } from '../../../shared/ui/ListHead';
import { Pager } from '../../../shared/ui/Pager';
import { LoadGuard } from '../welfare/parts';
import { shortRoomName } from './Timetable';
import type { AsanaLoad } from './useAsana';

export interface MyBookingsProps {
  load: AsanaLoad<readonly AsanaBooking[]>;
  onEdit: (booking: AsanaBooking) => void;
  onDelete: (booking: AsanaBooking) => void;
}

const PAGE_ROWS = 5;
const NOTE = '내가 담당자인 예약만 보입니다. 수정과 삭제는 아사나 작업에 바로 반영됩니다.';

/** '오늘 14:00–15:00 · 16층 COVALT' */
export function bookingWhen(booking: AsanaBooking, today: string): string {
  const day = booking.day === today ? '오늘' : dayLabel(booking.day);
  const time = `${formatMin(booking.startMin)}–${formatMin(booking.endMin)}`;
  return `${day} ${time} · ${floorLabel(booking.floor)} ${shortRoomName(booking.roomName)}`;
}

/** 다가오는 내 예약. 스크롤하지 않고 쪽으로 넘긴다. */
export function MyBookings({ load, onEdit, onDelete }: MyBookingsProps) {
  const [page, setPage] = useState(1);
  const bookings = load.data ?? [];
  const shown = paginate(bookings, page, PAGE_ROWS);
  const today = kstToday();

  return (
    <LoadGuard empty={load.data === null} loading={load.loading} error={load.error} onRetry={load.reload}>
      <div className="stack stack-tight">
        <ListHead title={`다가오는 내 예약 · ${bookings.length}건`}>
          <Pager page={shown.page} pageCount={shown.pageCount} onChange={setPage} label="내 예약" />
        </ListHead>
        <ul
          className="asana-mine"
          data-paged={shown.pageCount > 1 || undefined}
          style={{ '--page-rows': PAGE_ROWS } as CSSProperties}
        >
          {bookings.length === 0 && <li className="asana-mine-empty">다가오는 예약이 없습니다.</li>}
          {shown.items.map((booking) => (
            <li className="asana-mine-row" key={booking.gid}>
              <div className="asana-mine-text">
                <p className="asana-ellipsis">{booking.title}</p>
                <p className="welfare-small asana-ellipsis">{bookingWhen(booking, today)}</p>
              </div>
              <Button size="small" onClick={() => onEdit(booking)}>
                수정
              </Button>
              <Button size="small" onClick={() => onDelete(booking)}>
                삭제
              </Button>
            </li>
          ))}
        </ul>
        <p className="welfare-small">{NOTE}</p>
      </div>
    </LoadGuard>
  );
}
