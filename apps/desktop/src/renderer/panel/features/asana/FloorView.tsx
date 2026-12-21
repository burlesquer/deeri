import { WHY } from '../../why';
import { useEffect, useMemo, useRef, useState } from 'react';
import { floorLabel, type AsanaBooking, type AsanaDayView, type AsanaFloorId } from '../../../../common/asana';
import { dayLabel, formatDuration, formatMin, kstToday, shiftDay } from '../../../../common/asana-time';
import { PixelIcon } from '../../../shared/sprite/PixelIcon';
import { Button } from '../../../shared/ui/Button';
import { Notice } from '../../../shared/ui/Notice';
import { LoadGuard } from '../welfare/parts';
import { BookingDetail } from './BookingDetail';
import {
  adjustRange,
  dragAnchor,
  dragTo,
  FINE_PAGE_COUNT,
  gridView,
  layoutRoom,
  pageOf,
  pickSlot,
  viewEnd,
  ZOOMS,
  type Range,
  type Zoom,
} from './grid';
import { shortRoomName, Timetable, type RoomSelection } from './Timetable';
import { useKstNowMinutes, type AsanaLoad } from './useAsana';

export interface FloorViewProps {
  floor: AsanaFloorId;
  day: string;
  load: AsanaLoad<AsanaDayView>;
  selection: RoomSelection | null;
  /** 고치는 중인 예약: 그 예약의 지금 시간은 비어 있는 것으로 본다. */
  editingGid: string | null;
  /** 위에 안내가 떠 있다: 칸을 낮춰 패널이 넘치지 않게 한다. */
  crowded: boolean;
  onDay: (day: string) => void;
  onSelect: (selection: RoomSelection | null) => void;
  /** 반복 설정 버튼에 적을 말('안 함', '매주 수') */
  repeatLabel: string;
  onRepeat: () => void;
  /** 고른 시간이 아직 비어 있는지 확인하는 중 */
  booking: boolean;
  /** 고른 시간으로 예약 폼을 연다. */
  onBook: () => void;
  /** 예약하기를 눌렀다가 막힌 이유. 버튼이 있던 자리에, 평소의 안내 글 대신 보여 준다. */
  blocked: string | null;
  onEdit: (booking: AsanaBooking) => void;
  onDelete: (booking: AsanaBooking) => void;
}

const STEP = 10;

interface StepperProps {
  label: string;
  value: string;
  onStep: (delta: number) => void;
}

/** ◀ 14:00 ▶ : 10분씩 옮긴다. */
function Stepper({ label, value, onStep }: StepperProps) {
  return (
    <>
      <button type="button" className="pager-btn" aria-label={`${label} 10분 앞으로`} onClick={() => onStep(-STEP)}>
        <PixelIcon name="prev" scale={1} />
      </button>
      <span className="asana-step-value" aria-live="polite">
        {value}
      </span>
      <button type="button" className="pager-btn" aria-label={`${label} 10분 뒤로`} onClick={() => onStep(STEP)}>
        <PixelIcon name="next" scale={1} />
      </button>
    </>
  );
}

/** 한 층의 하루: 날짜 이동, 확대, 타임테이블, 그리고 고른 시간이나 회의 내용 */
export function FloorView(props: FloorViewProps) {
  const { floor, day, load, selection, editingGid, crowded, repeatLabel, booking, blocked } = props;
  const { onDay, onSelect, onRepeat, onBook, onEdit, onDelete } = props;
  const [zoom, setZoom] = useState<Zoom>(30);
  const [page, setPage] = useState(0);
  const [openGid, setOpenGid] = useState<string | null>(null);
  /** 지금 누르고 있는 끌기의 기준 자리. 빈 칸을 눌러 고른 때부터 손을 뗄 때까지만 있다. */
  const dragFrom = useRef<{ roomGid: string; anchor: Range } | null>(null);

  // 끌기는 칸을 눌러 고른 그 누름에만 이어진다: 다른 곳을 누른 채 칸 위를 지나가도 고른 시간이 바뀌지 않는다.
  // (누름은 칸의 처리보다 먼저 받도록 capture로 듣는다.)
  useEffect(() => {
    const end = (): void => {
      dragFrom.current = null;
    };
    window.addEventListener('pointerdown', end, true);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    return () => {
      window.removeEventListener('pointerdown', end, true);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
    };
  }, []);

  const today = kstToday();
  const now = useKstNowMinutes();
  /** 오늘일 때만 지난 시간이 있다. */
  const nowMin = day === today ? now : null;
  const view = gridView(zoom, page, crowded || load.error !== null);
  const rooms = load.data?.rooms ?? [];
  const bookings = useMemo(
    () => (load.data?.bookings ?? []).filter((booking) => booking.gid !== editingGid),
    [load.data, editingGid],
  );
  const busyOf = (roomGid: string): AsanaBooking[] => bookings.filter((booking) => booking.roomGid === roomGid);
  const opened = bookings.find((booking) => booking.gid === openGid) ?? null;
  /** 펼친 회의가 먼저 잡힌 다른 회의에 가려져 있으면 그 회의 */
  const openedOver = useMemo(() => {
    if (!opened) return null;
    const inRoom = bookings.filter((booking) => booking.roomGid === opened.roomGid);
    return layoutRoom(inRoom).overlaps.find((entry) => entry.booking.gid === opened.gid)?.over ?? null;
  }, [bookings, opened]);
  /** 고른 뒤 시간이 흘러 통째로 지나 버렸다. */
  const selectionPast = selection !== null && nowMin !== null && selection.endMin <= nowMin;
  const selectedRoom = rooms.find((room) => room.gid === selection?.roomGid) ?? null;

  const pick = (roomGid: string, slotStart: number): void => {
    const current = selection?.roomGid === roomGid ? selection : null;
    const picked = pickSlot(busyOf(roomGid), current, slotStart, view.unit, nowMin);
    if (!picked) return;
    dragFrom.current = { roomGid, anchor: dragAnchor(current, picked, slotStart) };
    setOpenGid(null);
    onSelect({ roomGid, ...picked });
  };

  const drag = (roomGid: string, slotStart: number): void => {
    const from = dragFrom.current;
    if (!from || from.roomGid !== roomGid) return;
    const dragged = dragTo(busyOf(roomGid), from.anchor, slotStart, view.unit);
    if (dragged) onSelect({ roomGid, ...dragged });
  };

  const adjust = (startDelta: number, endDelta: number): void => {
    if (!selection) return;
    const next = adjustRange(busyOf(selection.roomGid), selection, startDelta, endDelta, nowMin);
    if (!next) return;
    onSelect({ roomGid: selection.roomGid, ...next });
    // 10분 보기에서 고른 시간이 창 밖으로 나가면 그 쪽으로 따라간다.
    if (next.startMin < view.start || next.endMin > viewEnd(view)) setPage(pageOf(startDelta ? next.startMin : next.endMin - STEP));
  };

  const changeZoom = (next: Zoom): void => {
    setZoom(next);
    // 10분 보기로 바꾸면 고른 시간이 있는 쪽을 연다.
    setPage(pageOf(selection?.startMin ?? opened?.startMin ?? view.start));
  };

  const changeDay = (next: string): void => {
    setOpenGid(null);
    onSelect(null);
    onDay(next);
  };

  return (
    <div className="stack stack-tight">
      <div className="asana-bar">
        <button type="button" className="pager-btn" aria-label="전날" disabled={day <= today} onClick={() => changeDay(shiftDay(day, -1))}>
          <PixelIcon name="prev" scale={1} />
        </button>
        <h3 className="asana-day" aria-live="polite">
          {dayLabel(day)}
        </h3>
        <button type="button" className="pager-btn" aria-label="다음 날" onClick={() => changeDay(shiftDay(day, 1))}>
          <PixelIcon name="next" scale={1} />
        </button>
        {day !== today && (
          <Button variant="link" size="small" onClick={() => changeDay(today)}>
            오늘
          </Button>
        )}
        <span className="asana-zoom-label">한 칸</span>
        <span className="asana-seg" role="group" aria-label="한 칸의 길이">
          {ZOOMS.map((value) => (
            <button type="button" key={value} className="asana-seg-btn" aria-pressed={value === zoom} onClick={() => changeZoom(value)}>
              {value}분
            </button>
          ))}
        </span>
      </div>
      <LoadGuard empty={load.data === null} loading={load.loading} error={load.error} onRetry={load.reload}>
        <Timetable
          view={view}
          rooms={rooms}
          bookings={bookings}
          selection={selection}
          openGid={openGid}
          nowMin={nowMin}
          onPick={pick}
          onDrag={drag}
          onClear={() => onSelect(null)}
          onOpen={setOpenGid}
        />
        <div className="asana-legend">
          <span className="asana-legend-item" data-kind="busy">예약됨</span>
          <span className="asana-legend-item" data-kind="mine">내 예약</span>
          <span className="asana-legend-item" data-kind="picked">고른 시간</span>
          {/* 지난 칸은 오늘에만 있다: 다른 날에는 그 자리에 반복 예정을 적어, 범례가 한 줄을 넘지 않게 한다. */}
          {nowMin !== null ? (
            <span className="asana-legend-item" data-kind="past">지남</span>
          ) : (
            <span className="asana-legend-item" data-kind="planned">반복 예정</span>
          )}
          {zoom === 10 ? (
            <span className="asana-window">
              <button type="button" className="pager-btn" aria-label="앞 시간대" disabled={page <= 0} onClick={() => setPage(page - 1)}>
                <PixelIcon name="prev" scale={1} />
              </button>
              <span className="asana-window-label" aria-live="polite">
                {formatMin(view.start)}–{formatMin(viewEnd(view))}
              </span>
              <button
                type="button"
                className="pager-btn"
                aria-label="뒤 시간대"
                disabled={page >= FINE_PAGE_COUNT - 1}
                onClick={() => setPage(page + 1)}
              >
                <PixelIcon name="next" scale={1} />
              </button>
            </span>
          ) : (
            <span className="asana-window">
              {formatMin(view.start)} – {formatMin(viewEnd(view))}
            </span>
          )}
        </div>
        {opened && (
          <BookingDetail
            booking={opened}
            overTitle={openedOver?.title ?? null}
            where={`${floorLabel(floor)} · ${shortRoomName(opened.roomName)} · ${formatMin(opened.startMin)} – ${formatMin(opened.endMin)}`}
            onClose={() => setOpenGid(null)}
            // 내 예약이면 마지막 줄 오른쪽에 수정·삭제가 나란히 놓인다.
            actions={
              opened.mine &&
              // 반복 예정은 아직 아사나에 작업이 없다: 고치고 지우는 것은 지금 회차에서 한다.
              !opened.planned && (
                <>
                  <Button size="small" onClick={() => onEdit(opened)}>
                    수정
                  </Button>
                  <Button size="small" onClick={() => onDelete(opened)}>
                    삭제
                  </Button>
                </>
              )
            }
          />
        )}
        {!opened && selection && selectedRoom && (
          <section className="stack stack-tight" aria-label="고른 시간">
            <div className="asana-pick-head">
              <p className="welfare-small asana-ellipsis">
                {floorLabel(floor)} · {shortRoomName(selectedRoom.name)} · {dayLabel(day)}
              </p>
              <Button size="small" onClick={onRepeat}>
                반복 · {repeatLabel} ▶
              </Button>
              <Button size="small" onClick={() => onSelect(null)}>
                선택 해제
              </Button>
            </div>
            <div className="asana-pick">
              <Stepper label="시작" value={formatMin(selection.startMin)} onStep={(delta) => adjust(delta, 0)} />
              <span aria-hidden="true">~</span>
              <Stepper label="마감" value={formatMin(selection.endMin)} onStep={(delta) => adjust(0, delta)} />
              <span className="asana-pick-duration">{formatDuration(selection.endMin - selection.startMin)}</span>
              <Button variant="primary" onClick={onBook} disabled={selectionPast} why={WHY.slotPast} busy={booking} busyLabel="확인 중">
                {editingGid ? '이 시간으로' : '예약하기'}
              </Button>
            </div>
          </section>
        )}
        {!opened &&
          !(selection && selectedRoom) &&
          (blocked ? (
            // 안내 글과 같은 높이라, 떠도 타임테이블과 패널 높이가 그대로다.
            <div className="asana-blocked">
              <Notice tone="error">{blocked}</Notice>
            </div>
          ) : (
            <p className="asana-hint">빈 칸은 시작 → 끝 순서로 · 우클릭으로 선택 해제</p>
          ))}
      </LoadGuard>
    </div>
  );
}
