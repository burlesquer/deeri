import { WHY } from '../../why';
import { useState, type FormEvent } from 'react';
import {
  ASANA_LIMITS,
  asanaBookingInputSchema,
  floorLabel,
  TIME_INVALID_MESSAGE,
  type AsanaBooking,
  type AsanaBookingInput,
  type AsanaFloorId,
  type AsanaPerson,
  type AsanaRepeat,
} from '../../../../common/asana';
import { repeatSummary } from '../../../../common/asana-repeat';
import { dayLabel, formatMin, taskName } from '../../../../common/asana-time';
import type { ClientError } from '../../../../common/result';
import { fieldErrors } from '../../../../common/validation';
import { Button } from '../../../shared/ui/Button';
import { ErrorNotice } from '../../../shared/ui/ErrorNotice';
import { FormTitle } from '../../../shared/ui/FormTitle';
import { isDirty } from '../../../shared/ui/discard-guard';
import { useDiscardGuard } from '../../../shared/ui/useDiscardGuard';
import { Notice } from '../../../shared/ui/Notice';
import { TextField } from '../../../shared/ui/TextField';
import { InfoRows } from '../welfare/parts';
import { AttendeePicker } from './AttendeePicker';

/** 예약 폼이 다루는 자리와 시간. 타임테이블에서 고른 값이다. */
export interface BookingSlot {
  floor: AsanaFloorId;
  roomGid: string;
  roomName: string;
  day: string;
  startMin: number;
  endMin: number;
}

/** 폼에 적는 값. 회의실·시간을 다시 고르러 다녀와도 남는다. */
export interface BookingDraft {
  title: string;
  attendees: readonly AsanaPerson[];
}

export interface BookingFormProps {
  slot: BookingSlot;
  draft: BookingDraft;
  /** 고치는 중인 예약. 새 예약이면 null */
  editing: AsanaBooking | null;
  people: readonly AsanaPerson[] | null;
  /** 매주 반복. 고치는 중에는 쓰지 않는다. */
  repeat: AsanaRepeat | null;
  /** 반복으로 예약될 건수. 아직 모르면 null */
  repeatCount: number | null;
  busy: boolean;
  error: ClientError | null;
  onDraft: (draft: BookingDraft) => void;
  onSubmit: (input: AsanaBookingInput) => void;
  onRepick: () => void;
  onRepeat: () => void;
  onCancel: () => void;
}

const SLACK_NOTE = '시작 5분 전에 슬랙 알림';
/** 오류 안내가 뜨면 참석자 목록을 줄여, 패널이 넘쳐 스크롤이 생기지 않게 한다. */
const ROWS_WITH_ERROR = 2;
const EDIT_NOTE = '아사나 작업을 수정합니다';
const NEW_TITLE = '회의실 예약';
const EDIT_TITLE = '예약 수정';

/** 예약 만들기와 수정. 작업 이름의 [시작-마감], 담당자, 시작·마감 시각은 알아서 들어간다. */
export function BookingForm(props: BookingFormProps) {
  const { slot, draft, editing, people, repeat, repeatCount, busy, error } = props;
  const { onDraft, onSubmit, onRepick, onRepeat, onCancel } = props;
  const repeating = repeat !== null && !editing;
  const bookLabel = !repeating ? '예약' : repeatCount === null ? '반복 예약' : `${repeatCount}건 예약`;
  const [titleError, setTitleError] = useState<string | null>(null);
  /** 제목 말고 다른 값이 맞지 않을 때(10분 단위가 아닌 시간 등) */
  const [slotError, setSlotError] = useState<string | null>(null);
  /** 폼이 열릴 때의 값. 회의실·시간을 다시 고르러 다녀오면 그때의 값이 기준이 된다. */
  // 처음 값은 고치던 예약(새 예약이면 빈 값)이다. 반복 설정을 다녀와도 그사이 적은 것을 쓰던 내용으로 센다.
  const initial = draftKey({ title: editing?.title ?? '', attendees: editing?.attendees ?? [] });
  const guard = useDiscardGuard({ dirty: isDirty(initial, draftKey(draft)), busy, onClose: onCancel });

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    // 꺼진 예약 버튼은 제출 버튼이 아니어서, 제목 칸에서 Enter를 누르면 여기로 온다.
    if (repeating && repeatCount === 0) return;
    const input = {
      floor: slot.floor,
      roomGid: slot.roomGid,
      day: slot.day,
      startMin: slot.startMin,
      endMin: slot.endMin,
      title: draft.title,
      attendeeGids: draft.attendees.map((person) => person.gid),
    };
    const parsed = asanaBookingInputSchema.safeParse(input);
    if (!parsed.success) {
      const title = fieldErrors(asanaBookingInputSchema, input)['title'] ?? null;
      setTitleError(title);
      return setSlotError(title ? null : TIME_INVALID_MESSAGE);
    }
    setTitleError(null);
    setSlotError(null);
    onSubmit(parsed.data);
  };

  return (
    <form className="stack" onSubmit={submit} noValidate>
      <section className="stack stack-tight" aria-label="회의실과 시간">
        <FormTitle title={editing ? EDIT_TITLE : NEW_TITLE} level={2} />
        <InfoRows
          rows={[
            { label: '회의실', value: `${floorLabel(slot.floor)} · ${slot.roomName}` },
            { label: repeating ? '첫 날' : '날짜', value: dayLabel(slot.day) },
            { label: '시간', value: `${formatMin(slot.startMin)} – ${formatMin(slot.endMin)}` },
            { label: '담당자', value: '나' },
            ...(editing ? [] : [{ label: '반복', value: repeat ? repeatSummary(repeat) : '안 함' }]),
          ]}
        />
        <div className="asana-form-links">
          <Button variant="link" size="small" onClick={onRepick} disabled={busy}>
            ◀ 회의실·시간 다시 고르기
          </Button>
          {!editing && (
            <Button variant="link" size="small" onClick={onRepeat} disabled={busy}>
              반복 설정 ▶
            </Button>
          )}
        </div>
      </section>
      <div className="stack stack-tight">
        <TextField
          label="회의 제목"
          value={draft.title}
          onChange={(title) => onDraft({ ...draft, title })}
          error={titleError}
          maxLength={ASANA_LIMITS.titleMax}
          disabled={busy}
          autoFocus
        />
        <p className="asana-preview">
          <span>아사나 작업 이름</span>
          <span className="asana-preview-name">{taskName(draft.title || '회의 제목', slot.startMin, slot.endMin)}</span>
        </p>
      </div>
      <AttendeePicker
        people={people}
        selected={draft.attendees}
        onChange={(attendees) => onDraft({ ...draft, attendees })}
        disabled={busy}
        rows={error || slotError ? ROWS_WITH_ERROR : undefined}
      />
      {slotError && <Notice tone="error">{slotError}</Notice>}
      <ErrorNotice error={error} />
      <div className="verify-actions">
        <p className="verify-stored">{editing ? EDIT_NOTE : SLACK_NOTE}</p>
        <Button onClick={guard.requestClose} disabled={busy}>
          취소
        </Button>
        <Button type="submit" variant="primary" busy={busy} busyLabel="보내는 중" disabled={repeating && repeatCount === 0} why={WHY.repeatNoDay}>
          {editing ? '저장' : bookLabel}
        </Button>
      </div>
      {guard.dialog}
    </form>
  );
}

/** 달라졌는지 견줄 때 쓰는 폼 값의 요약 */
function draftKey(draft: BookingDraft): { title: string; attendees: readonly string[] } {
  return { title: draft.title, attendees: draft.attendees.map((person) => person.gid) };
}
