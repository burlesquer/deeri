import type { CSSProperties } from 'react';
import type { AsanaBooking, AsanaRoom } from '../../../../common/asana';
import { formatMin } from '../../../../common/asana-time';
import { clipBox, isPastSlot, linePx, slotLine, type GridView, type Range } from './grid';

export interface RoomSelection extends Range {
  roomGid: string;
}

export interface TimetableProps {
  view: GridView;
  rooms: readonly AsanaRoom[];
  bookings: readonly AsanaBooking[];
  selection: RoomSelection | null;
  /** 내용을 펼쳐 보고 있는 회의 */
  openGid: string | null;
  /** 지금 시각(분). 오늘이 아니면 null: 지난 칸과 지금 선을 그리지 않는다. */
  nowMin: number | null;
  /** 빈 칸을 눌렀다. */
  onPick: (roomGid: string, slotStart: number) => void;
  /** 누른 채로 다른 칸 위로 끌었다. */
  onDrag: (roomGid: string, slotStart: number) => void;
  /** 우클릭: 고른 시간을 푼다. */
  onClear: () => void;
  onOpen: (gid: string) => void;
}

/** 글자가 들어갈 만한 높이 */
const LABEL_MIN_PX = 14;
const PRIMARY_BUTTON = 1;

/** 룸 이름에서 뒤의 ' ROOM'을 떼어 좁은 칸에 맞춘다. */
export const shortRoomName = (name: string): string => name.replace(/\s*ROOM\s*$/i, '').trim() || name;

const gutterLabel = (view: GridView, min: number): string => {
  if (min % 60 === 0) return view.unit === 10 ? formatMin(min) : formatMin(min).slice(0, 2);
  return view.unit === 10 && min % 30 === 0 ? ':30' : '';
};

/** 룸마다 한 줄씩 세운 하루의 시간표. 회의는 실제 시각에 맞춰 그리고, 빈 칸은 눌러서 고른다. */
export function Timetable(props: TimetableProps) {
  const { view, rooms, bookings, selection, openGid, nowMin, onPick, onDrag, onClear, onOpen } = props;
  const nowTop = linePx(view, nowMin);
  const slots = Array.from({ length: view.count }, (_, index) => view.start + index * view.unit);
  const columns = { '--room-columns': rooms.length, '--row-px': `${view.rowPx}px` } as CSSProperties;

  return (
    <div className="tt" style={columns}>
      <div className="tt-head">
        <div className="tt-head-gutter" />
        <div className="tt-columns">
          {rooms.map((room) => (
            <div className="tt-room-name" key={room.gid} title={room.name}>
              {shortRoomName(room.name)}
            </div>
          ))}
        </div>
      </div>
      <div
        className="tt-body"
        // 우클릭은 고른 시간을 푼다. 늘이고 줄이는 왼쪽 클릭과 겹치지 않는다.
        onContextMenu={(event) => {
          event.preventDefault();
          if (selection) onClear();
        }}
      >
        <div className="tt-gutter" aria-hidden="true">
          {slots.map((min, index) => (
            <div className="tt-gutter-cell" data-line={slotLine(min, index)} key={min}>
              {gutterLabel(view, min)}
            </div>
          ))}
          {nowTop !== null && nowMin !== null && (
            <span className="tt-now-tag" style={{ top: nowTop }}>
              {formatMin(nowMin)}
            </span>
          )}
        </div>
        <div className="tt-columns">
          {rooms.map((room) => {
            const picked = selection?.roomGid === room.gid ? clipBox(view, selection.startMin, selection.endMin) : null;
            return (
              <div className="tt-room" key={room.gid}>
                {slots.map((min, index) => {
                  const past = isPastSlot(min, view.unit, nowMin);
                  return (
                  <button
                    type="button"
                    className="tt-slot"
                    key={min}
                    data-line={slotLine(min, index)}
                    data-past={past || undefined}
                    disabled={past}
                    aria-label={`${room.name} ${formatMin(min)}${past ? ' (지남)' : ''}`}
                    // 마우스는 누르는 순간 고르고(끌어서 늘릴 수 있게), 키보드는 click으로 고른다.
                    onPointerDown={(event) => event.button === 0 && onPick(room.gid, min)}
                    onPointerEnter={(event) => event.buttons === PRIMARY_BUTTON && onDrag(room.gid, min)}
                    onClick={(event) => event.detail === 0 && onPick(room.gid, min)}
                  />
                  );
                })}
                {nowTop !== null && <div className="tt-now" style={{ top: nowTop }} aria-hidden="true" />}
                {bookings
                  .filter((booking) => booking.roomGid === room.gid)
                  .map((booking) => {
                    const box = clipBox(view, booking.startMin, booking.endMin);
                    if (!box) return null;
                    const time = `${formatMin(booking.startMin)}-${formatMin(booking.endMin)}`;
                    return (
                      <button
                        type="button"
                        className="tt-meeting"
                        key={booking.gid}
                        data-mine={booking.mine || undefined}
                        data-open={booking.gid === openGid || undefined}
                        style={{ top: box.top, height: box.height }}
                        aria-label={`${booking.title} ${time}`}
                        onClick={() => onOpen(booking.gid)}
                      >
                        {box.height >= LABEL_MIN_PX ? `${formatMin(booking.startMin)} ${booking.title}` : ''}
                      </button>
                    );
                  })}
                {picked && selection && (
                  <div className="tt-picked" style={{ top: picked.top, height: picked.height }}>
                    <span className="tt-picked-time">
                      {formatMin(selection.startMin)}-{formatMin(selection.endMin)}
                    </span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
