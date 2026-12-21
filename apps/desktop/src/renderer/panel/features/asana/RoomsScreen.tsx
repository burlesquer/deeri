import { useRef, useState } from 'react';
import {
  ASANA_FLOORS,
  type AsanaBooking,
  type AsanaBookingInput,
  type AsanaFloorId,
  type AsanaRepeat,
  type AsanaRepeatDay,
} from '../../../../common/asana';
import { repeatNotice, repeatSummary } from '../../../../common/asana-repeat';
import { ok } from '../../../../common/result';
import { kstToday } from '../../../../common/asana-time';
import { Button } from '../../../shared/ui/Button';
import { ConfirmDialog } from '../../../shared/ui/ConfirmDialog';
import { Notice } from '../../../shared/ui/Notice';
import { tabId, tabPanelId, Tabs, type TabItem } from '../../../shared/ui/Tabs';
import type { ScreenProps } from '../../router';
import { BookingForm, type BookingDraft, type BookingSlot } from './BookingForm';
import { FloorView } from './FloorView';
import { isTaken } from './grid';
import { bookingWhen, MyBookings } from './MyBookings';
import { MY_MEETINGS_LABEL, NEW_MEETINGS_LABEL } from './my-meetings';
import { RepeatForm } from './RepeatForm';
import type { RoomSelection } from './Timetable';
import { useAsanaLoad, useAsanaRequest } from './useAsana';
import { useAsanaNews } from './useAsanaNews';
import '../welfare/welfare.css';
import '../welfare/welfare-manage.css';
import './asana.css';

type TabId = AsanaFloorId | 'mine';

const FLOOR_TABS: readonly TabItem<TabId>[] = ASANA_FLOORS.map((floor) => ({ id: floor.id, label: floor.label }));
/** 새로 참석하게 된 회의가 남아 있으면 내 회의 탭에 느낌표가 붙는다. */
const tabsOf = (hasNews: boolean): readonly TabItem<TabId>[] => [
  ...FLOOR_TABS,
  { id: 'mine', label: MY_MEETINGS_LABEL, alert: hasNews ? NEW_MEETINGS_LABEL : null },
];
const EMPTY_DRAFT: BookingDraft = { title: '', attendees: [] };
const BOOKED_NOTICE = '예약했습니다.';
const UPDATED_NOTICE = '예약을 고쳤습니다.';
const DELETED_NOTICE = '예약을 삭제했습니다.';
const TAKEN_NOTICE = '그사이 다른 회의가 잡혔습니다. 시간을 다시 골라 주세요.';
const NO_REPEAT_LABEL = '안 함';
const NO_DAYS: readonly AsanaRepeatDay[] = [];

const slotOf = (booking: AsanaBooking): BookingSlot => ({
  floor: booking.floor,
  roomGid: booking.roomGid,
  roomName: booking.roomName,
  day: booking.day,
  startMin: booking.startMin,
  endMin: booking.endMin,
});

/** 회의실 예약: 층별 타임테이블과 내 회의, 그리고 예약을 만들고 고치는 폼. 예약은 곧 아사나 작업이다. */
export function RoomsScreen({ navigate, notice }: ScreenProps) {
  const [tab, setTab] = useState<TabId>(ASANA_FLOORS[0].id);
  const [floor, setFloor] = useState<AsanaFloorId>(ASANA_FLOORS[0].id);
  const [day, setDay] = useState(kstToday);
  const [selection, setSelection] = useState<RoomSelection | null>(null);
  /** 기다리는 사이 고른 시간이나 탭이 바뀌었는지 보려고 지금 값을 둔다. */
  const latest = useRef({ selection, tab });
  latest.current = { selection, tab };
  /** 예약하기를 누른 뒤, 고른 시간이 아직 비어 있는지 아사나에 다시 묻는 중 */
  const [checking, setChecking] = useState(false);
  /** 다시 물어보니 그사이 다른 회의가 잡혀 있었다. 시간을 새로 고르면 지운다. */
  const [taken, setTaken] = useState(false);
  /** 폼이 다루는 자리와 시간. 폼을 열 때 정한다. */
  const [slot, setSlot] = useState<BookingSlot | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [draft, setDraft] = useState<BookingDraft>(EMPTY_DRAFT);
  const [editing, setEditing] = useState<AsanaBooking | null>(null);
  const [deleting, setDeleting] = useState<AsanaBooking | null>(null);
  /** 매주 반복. 새 예약에만 쓴다. */
  const [repeat, setRepeat] = useState<AsanaRepeat | null>(null);
  /** 반복 설정을 연 곳: 닫으면 그리로 돌아간다. */
  const [repeatFrom, setRepeatFrom] = useState<'grid' | 'form' | null>(null);
  const [done, setDone] = useState<string | null>(null);
  /** 예약이 바뀔 때마다 올려, 목록을 새로 받는다. */
  const [version, setVersion] = useState(0);

  const dayLoad = useAsanaLoad(navigate, () => window.deeri.asana.day({ floor, day }), `${floor}:${day}:${version}`);
  const mineLoad = useAsanaLoad(navigate, () => window.deeri.asana.mine(), `mine:${version}`);
  const peopleLoad = useAsanaLoad(navigate, () => window.deeri.asana.people(), 'people');
  const news = useAsanaNews();
  /** 타임테이블에서 고른 자리와 시간 */
  const pickedSlot = (): BookingSlot | null => {
    const room = dayLoad.data?.rooms.find((entry) => entry.gid === selection?.roomGid);
    if (!selection || !room) return null;
    return { floor, roomGid: room.gid, roomName: room.name, day, startMin: selection.startMin, endMin: selection.endMin };
  };
  /** 반복으로 몇 건이 예약될지: 폼을 열어 둔 동안에만 센다. */
  const counting = formOpen && slot !== null && repeat !== null && !editing;
  const repeatLoad = useAsanaLoad<readonly AsanaRepeatDay[]>(
    navigate,
    () =>
      counting
        ? window.deeri.asana.repeatCheck({
            floor: slot.floor,
            roomGid: slot.roomGid,
            day: slot.day,
            startMin: slot.startMin,
            endMin: slot.endMin,
            repeat,
          })
        : Promise.resolve(ok(NO_DAYS)),
    counting ? JSON.stringify([slot, repeat, version]) : 'none',
  );
  const repeatCount = counting && repeatLoad.data ? repeatLoad.data.filter((entry) => entry.state === 'free').length : null;
  const saving = useAsanaRequest(navigate);
  const removing = useAsanaRequest(navigate);

  const reset = (): void => {
    setFormOpen(false);
    setSlot(null);
    setEditing(null);
    setDraft(EMPTY_DRAFT);
    setSelection(null);
    setTaken(false);
    setRepeat(null);
    setRepeatFrom(null);
    saving.clearError();
  };

  const select = (next: RoomSelection | null): void => {
    setSelection(next);
    setTaken(false);
  };

  const changeTab = (next: TabId): void => {
    setTab(next);
    setDone(null);
    if (next === 'mine') return;
    setFloor(next);
    select(null);
  };

  /**
   * 타임테이블에서 고른 시간으로 폼을 연다.
   * 화면을 띄워 둔 사이 다른 사람이 그 시간을 잡았을 수 있다: 제목과 참석자를 적기 전에 새로 받아 확인한다.
   */
  const book = async (): Promise<void> => {
    const picked = pickedSlot();
    if (!picked || checking) return;
    const asked = selection;
    setDone(null);
    setChecking(true);
    const fresh = await dayLoad.refresh();
    setChecking(false);
    // 받지 못했으면 타임테이블 위에 오류가 뜬다. 기다리는 사이 시간을 다시 골랐거나 내 회의로 넘어갔으면 폼을 열지 않는다.
    if (!fresh || latest.current.selection !== asked || latest.current.tab !== picked.floor) return;
    const roomGone = !fresh.rooms.some((room) => room.gid === picked.roomGid);
    if (roomGone || isTaken(fresh.bookings, picked, editing?.gid ?? null)) {
      setSelection(null);
      setTaken(true);
      return;
    }
    setSlot(picked);
    setFormOpen(true);
  };

  const edit = (booking: AsanaBooking): void => {
    setEditing(booking);
    setDraft({ title: booking.title, attendees: booking.attendees });
    setSlot(slotOf(booking));
    setFloor(booking.floor);
    setDay(booking.day);
    setSelection({ roomGid: booking.roomGid, startMin: booking.startMin, endMin: booking.endMin });
    setDone(null);
    setTaken(false);
    setRepeat(null);
    saving.clearError();
    setFormOpen(true);
  };

  /** 날짜가 바뀌면 첫 날의 요일이 달라진다: 정해 둔 반복은 버린다. */
  const changeDay = (next: string): void => {
    setDay(next);
    setRepeat(null);
  };

  const applyRepeat = (next: AsanaRepeat | null): void => {
    setRepeat(next);
    setRepeatFrom(null);
    saving.clearError();
  };

  /** 반복 예약: 비어 있는 날마다 하나씩 만든다. */
  const submitRepeat = async (input: AsanaBookingInput, weekly: AsanaRepeat): Promise<void> => {
    const result = await saving.run(() => window.deeri.asana.createRepeat({ ...input, repeat: weekly }));
    setVersion((value) => value + 1);
    if (!result) return;
    const first = result.created[0];
    reset();
    if (first) {
      setFloor(first.floor);
      setTab(first.floor);
      setDay(first.day);
    }
    setDone(repeatNotice(result));
  };

  /** 폼을 접고 타임테이블로 돌아가 회의실과 시간을 다시 고른다. 적던 내용은 남는다. */
  const repick = (): void => {
    if (slot) {
      setFloor(slot.floor);
      setTab(slot.floor);
      setDay(slot.day);
    }
    // 다시 고른 시간에는 앞선 실패(겹침 등)가 해당하지 않는다.
    saving.clearError();
    setFormOpen(false);
  };

  const submit = async (input: AsanaBookingInput): Promise<void> => {
    if (repeat && !editing) return submitRepeat(input, repeat);
    const saved = await saving.run(() =>
      editing ? window.deeri.asana.update({ ...input, gid: editing.gid }) : window.deeri.asana.create(input),
    );
    // 그사이 다른 사람이 그 시간을 잡았을 수 있다: 실패해도 목록은 새로 받아 둔다.
    setVersion((value) => value + 1);
    if (!saved) return;
    const message = editing ? UPDATED_NOTICE : BOOKED_NOTICE;
    reset();
    setFloor(saved.floor);
    setTab(saved.floor);
    setDay(saved.day);
    setDone(message);
  };

  const remove = async (): Promise<void> => {
    if (!deleting) return;
    const removed = await removing.run(() => window.deeri.asana.remove({ gid: deleting.gid }));
    if (!removed) return;
    setDeleting(null);
    if (editing?.gid === deleting.gid) reset();
    setVersion((value) => value + 1);
    setDone(DELETED_NOTICE);
  };

  const closeDelete = (): void => {
    setDeleting(null);
    removing.clearError();
  };

  const repeatSlot = repeatFrom === 'form' ? slot : repeatFrom === 'grid' ? pickedSlot() : null;
  if (repeatSlot) {
    return (
      <RepeatForm
        // 자리나 시간이 달라지면 처음부터 다시 정한다.
        key={JSON.stringify(repeatSlot)}
        navigate={navigate}
        slot={repeatSlot}
        value={repeat}
        onApply={applyRepeat}
        onCancel={() => setRepeatFrom(null)}
      />
    );
  }

  if (formOpen && slot) {
    return (
      <BookingForm
        slot={slot}
        draft={draft}
        editing={editing}
        people={peopleLoad.data}
        repeat={repeat}
        repeatCount={repeatCount}
        busy={saving.busy}
        error={saving.error}
        onDraft={setDraft}
        onSubmit={(input) => void submit(input)}
        onRepick={repick}
        onRepeat={() => setRepeatFrom('form')}
        onCancel={reset}
      />
    );
  }

  return (
    <div className="stack stack-tight">
      <Tabs label="층" tabs={tabsOf(news.fresh.size > 0)} value={tab} onChange={changeTab} />
      {notice && <Notice>{notice}</Notice>}
      {done && <Notice>{done}</Notice>}
      {taken && tab !== 'mine' && <Notice tone="error">{TAKEN_NOTICE}</Notice>}
      {editing && (
        <p className="asana-editing" role="status">
          <span className="asana-ellipsis">「{editing.title}」의 회의실·시간을 다시 고릅니다.</span>
          <Button size="small" onClick={reset}>
            그만두기
          </Button>
        </p>
      )}
      <div role="tabpanel" id={tabPanelId(tab)} aria-labelledby={tabId(tab)}>
        {tab === 'mine' ? (
          <MyBookings
            load={mineLoad}
            fresh={news.fresh}
            onOpen={(booking) => news.markSeen(booking.gid)}
            onEdit={edit}
            onDelete={setDeleting}
          />
        ) : (
          <FloorView
            // 층이나 날짜가 바뀌면 펼쳐 둔 회의와 시간대 쪽을 처음으로 돌린다.
            key={`${floor}:${day}`}
            floor={floor}
            day={day}
            load={dayLoad}
            selection={selection}
            editingGid={editing?.gid ?? null}
            crowded={Boolean(notice || done || editing || taken)}
            repeatLabel={editing ? null : repeat ? repeatSummary(repeat) : NO_REPEAT_LABEL}
            onDay={changeDay}
            onSelect={select}
            onRepeat={() => setRepeatFrom('grid')}
            booking={checking}
            onBook={() => void book()}
            onEdit={edit}
            onDelete={setDeleting}
          />
        )}
      </div>
      <ConfirmDialog
        open={deleting !== null}
        title="예약 삭제"
        message={deleting ? `「${deleting.title}」 예약을 삭제할까요?` : undefined}
        confirmLabel="삭제"
        busy={removing.busy}
        error={removing.error?.message ?? null}
        onConfirm={() => void remove()}
        onCancel={closeDelete}
      >
        {deleting && (
          <div className="stack stack-tight">
            <p className="welfare-small">{bookingWhen(deleting, kstToday())}</p>
            <p className="welfare-small">아사나 작업도 함께 삭제됩니다.</p>
          </div>
        )}
      </ConfirmDialog>
    </div>
  );
}
