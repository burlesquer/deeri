import { useState, type CSSProperties } from 'react';
import { floorLabel, shortRoomName, type AsanaBooking } from '../../../../common/asana';
import { dayLabel, formatMin, kstToday } from '../../../../common/asana-time';
import { paginate } from '../../../shared/paginate';
import { AlertMark } from '../../../shared/ui/AlertMark';
import { Button } from '../../../shared/ui/Button';
import { ListHead } from '../../../shared/ui/ListHead';
import { Pager } from '../../../shared/ui/Pager';
import { LoadGuard } from '../welfare/parts';
import { BookingDetail } from './BookingDetail';
import { RepeatIcon } from './RepeatIcon';
import { meetingWhere, MY_MEETINGS_LABEL, NEW_MEETING_LABEL, ownerNote } from './my-meetings';
import type { AsanaLoad } from './useAsana';

export interface MyBookingsProps {
  load: AsanaLoad<readonly AsanaBooking[]>;
  /** 느낌표를 붙일 회의(새로 참석하게 됐고 아직 눌러 보지 않은 것)의 gid */
  fresh: ReadonlySet<string>;
  /** 줄을 눌러 내용을 펼쳤다: 그 회의의 느낌표가 사라진다. */
  onOpen: (booking: AsanaBooking) => void;
  onEdit: (booking: AsanaBooking) => void;
  onDelete: (booking: AsanaBooking) => void;
}

const PAGE_ROWS = 5;
const NOTE = '내가 담당자이거나 참석자인 회의가 보입니다.';

/** '오늘 14:00–15:00 · 16층 COVALT' */
export function bookingWhen(booking: AsanaBooking, today: string): string {
  const day = booking.day === today ? '오늘' : dayLabel(booking.day);
  const time = `${formatMin(booking.startMin)}–${formatMin(booking.endMin)}`;
  return `${day} ${time} · ${floorLabel(booking.floor)} ${shortRoomName(booking.roomName)}`;
}

/**
 * 다가오는 내 회의. 스크롤하지 않고 쪽으로 넘긴다.
 * 내가 담당자인 예약에는 수정·삭제가, 참석만 하는 남의 회의에는 「참석」 표시와 담당자가 붙는다.
 * 줄을 누르면 목록 아래에 그 회의의 내용이 펼쳐진다(목록은 제자리에 있다). 새로 참석하게 된 회의의 느낌표는 그때 사라진다.
 */
export function MyBookings({ load, fresh, onOpen, onEdit, onDelete }: MyBookingsProps) {
  const [page, setPage] = useState(1);
  const [openGid, setOpenGid] = useState<string | null>(null);
  const bookings = load.data ?? [];
  const shown = paginate(bookings, page, PAGE_ROWS);
  const today = kstToday();
  // 회의가 목록에서 빠지면 펼쳐 둔 내용도 접힌다.
  const opened = shown.items.find((booking) => booking.gid === openGid) ?? null;

  /** 쪽을 넘기면 펼쳐 둔 내용을 접는다: 돌아왔을 때 저절로 다시 펼쳐지지 않는다. */
  const changePage = (next: number): void => {
    setPage(next);
    setOpenGid(null);
  };

  const toggle = (booking: AsanaBooking): void => {
    if (opened?.gid === booking.gid) return setOpenGid(null);
    setOpenGid(booking.gid);
    onOpen(booking);
  };

  return (
    <LoadGuard empty={load.data === null} loading={load.loading} error={load.error} onRetry={load.reload}>
      <div className="stack stack-tight">
        <ListHead title={`다가오는 ${MY_MEETINGS_LABEL} · ${bookings.length}건`}>
          <Pager page={shown.page} pageCount={shown.pageCount} onChange={changePage} label={MY_MEETINGS_LABEL} />
        </ListHead>
        <ul
          className="asana-mine"
          data-paged={shown.pageCount > 1 || undefined}
          style={{ '--page-rows': PAGE_ROWS } as CSSProperties}
        >
          {bookings.length === 0 && <li className="asana-mine-empty">다가오는 회의가 없습니다.</li>}
          {shown.items.map((booking) => {
            const owner = ownerNote(booking);
            const when = owner ? `${bookingWhen(booking, today)} · ${owner}` : bookingWhen(booking, today);
            const open = opened?.gid === booking.gid;
            return (
              <li className="asana-mine-row" key={booking.gid} data-open={open || undefined}>
                <button type="button" className="asana-mine-text" aria-expanded={open} onClick={() => toggle(booking)}>
                  <span className="asana-mine-title">
                    <span className="asana-ellipsis">{booking.title}</span>
                    {booking.repeat && <RepeatIcon />}
                    {fresh.has(booking.gid) && <AlertMark label={NEW_MEETING_LABEL} />}
                  </span>
                  {/* 줄이 길면 끝의 담당자부터 잘린다: 마우스를 올리면 전부 보이게 한다. */}
                  <span className="welfare-small asana-ellipsis" title={when}>
                    {when}
                  </span>
                </button>
                {booking.mine ? (
                  <>
                    <Button size="small" onClick={() => onEdit(booking)}>
                      수정
                    </Button>
                    <Button size="small" onClick={() => onDelete(booking)}>
                      삭제
                    </Button>
                  </>
                ) : (
                  <span className="asana-mine-tag">참석</span>
                )}
              </li>
            );
          })}
        </ul>
        {opened && <BookingDetail booking={opened} where={meetingWhere(opened, today)} onClose={() => setOpenGid(null)} />}
        <p className="welfare-small">{NOTE}</p>
      </div>
    </LoadGuard>
  );
}
