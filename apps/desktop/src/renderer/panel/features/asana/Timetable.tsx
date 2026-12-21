import type { CSSProperties } from 'react';
import { shortRoomName, type AsanaBooking, type AsanaRoom } from '../../../../common/asana';
import { formatMin } from '../../../../common/asana-time';
import { clipBox, isPastSlot, layoutRoom, linePx, slotLine, type GridView, type Range } from './grid';
import { RepeatIcon } from './RepeatIcon';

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
/** 「+1」 한 칸의 너비(px). 가려진 회의가 여럿이면 이만큼씩 왼쪽으로 놓는다. */
const OVERLAP_PX = 22;

export { shortRoomName };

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
            const layout = layoutRoom(bookings.filter((booking) => booking.roomGid === room.gid));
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
                {layout.blocks.map(({ booking, startMin, endMin }) => {
                  const box = clipBox(view, startMin, endMin);
                  if (!box) return null;
                  const time = `${formatMin(booking.startMin)}-${formatMin(booking.endMin)}`;
                  const roomy = box.height >= LABEL_MIN_PX;
                  const notes = `${booking.repeat ? ' 반복' : ''}${booking.planned ? ' 예정' : ''}`;
                  return (
                    <button
                      type="button"
                      className="tt-meeting"
                      key={`${booking.gid}:${startMin}`}
                      data-mine={booking.mine || undefined}
                      data-planned={booking.planned || undefined}
                      data-open={booking.gid === openGid || undefined}
                      style={{ top: box.top, height: box.height }}
                      aria-label={`${booking.title} ${time}${notes}`}
                      onClick={() => onOpen(booking.gid)}
                    >
                      {roomy && <span className="tt-meeting-text">{`${formatMin(booking.startMin)} ${booking.title}`}</span>}
                      {roomy && booking.repeat && (
                        <span className="tt-meeting-repeat">
                          <RepeatIcon />
                        </span>
                      )}
                    </button>
                  );
                })}
                {layout.overlaps.map(({ booking, over, startMin, endMin, lane }) => {
                  const box = clipBox(view, startMin, endMin);
                  if (!box) return null;
                  const label = `${booking.title} ${formatMin(booking.startMin)}-${formatMin(booking.endMin)} · 「${over.title}」와 겹침`;
                  return (
                    <button
                      type="button"
                      className="tt-overlap"
                      key={`${booking.gid}:${over.gid}:${startMin}`}
                      data-open={booking.gid === openGid || undefined}
                      style={{ top: box.top, height: box.height, right: 2 + lane * OVERLAP_PX, width: OVERLAP_PX }}
                      aria-label={label}
                      title={label}
                      onClick={() => onOpen(booking.gid)}
                    >
                      {box.height >= LABEL_MIN_PX ? '+1' : ''}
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
