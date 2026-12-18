import { WHY, whyProps } from '../../why';
import { useState } from 'react';
import { floorLabel, REPEAT_WEEKS_MAX, type AsanaRepeat, type AsanaRepeatDay } from '../../../../common/asana';
import {
  defaultRepeat,
  PICKABLE_WEEKDAYS,
  repeatUntil,
  toggleWeekday,
  weekdayName,
  weekdayOf,
} from '../../../../common/asana-repeat';
import { dayLabel, formatMin } from '../../../../common/asana-time';
import { ok } from '../../../../common/result';
import { paginate } from '../../../shared/paginate';
import { PixelIcon } from '../../../shared/sprite/PixelIcon';
import { Button } from '../../../shared/ui/Button';
import { FormTitle } from '../../../shared/ui/FormTitle';
import { useDiscardGuard } from '../../../shared/ui/useDiscardGuard';
import { ListHead } from '../../../shared/ui/ListHead';
import { Pager } from '../../../shared/ui/Pager';
import type { Navigate } from '../../router';
import { InfoRows, LoadGuard } from '../welfare/parts';
import type { BookingSlot } from './BookingForm';
import { useAsanaLoad, useSettled } from './useAsana';

export interface RepeatFormProps {
  navigate: Navigate;
  slot: BookingSlot;
  /** 지금 정해 둔 반복. 없으면 null */
  value: AsanaRepeat | null;
  onApply: (repeat: AsanaRepeat | null) => void;
  onCancel: () => void;
}

const PAGE_ROWS = 6;
/** 요일·기간을 고르고 이만큼 잠잠하면 비어 있는지 묻는다. */
const CHECK_DELAY_MS = 350;
const NO_DAYS: readonly AsanaRepeatDay[] = [];
const STATE_TAGS: Record<AsanaRepeatDay['state'], string> = { free: '가능', busy: '겹침', past: '지남' };
const TITLE = '반복 설정';
const SKIP_NOTE = '겹치거나 지난 날은 빼고 예약합니다';

const clashNote = (entry: AsanaRepeatDay): string => (entry.clash ? `${entry.clash.title} · ${entry.clash.ownerName}` : '');

/** 반복 설정: 매주 무슨 요일에 몇 주 동안. 날마다 그 시간이 비어 있는지 보여 준다. */
export function RepeatForm({ navigate, slot, value, onApply, onCancel }: RepeatFormProps) {
  const [weekly, setWeekly] = useState(value !== null);
  const [repeat, setRepeat] = useState<AsanaRepeat>(() => value ?? defaultRepeat(slot.day));
  const [page, setPage] = useState(1);
  // 반복 설정은 예약 폼으로 돌아갈 뿐 버려지는 입력이 없다. Esc가 패널이 아니라 이 단계를 닫게만 한다.
  const guard = useDiscardGuard({ dirty: false, onClose: onCancel });

  const { floor, roomGid, day, startMin, endMin } = slot;
  const asked = useSettled(repeat, CHECK_DELAY_MS);
  /** 화면의 목록이 지금 고른 요일·기간의 것인지 */
  const current = asked === repeat;
  const load = useAsanaLoad<readonly AsanaRepeatDay[]>(
    navigate,
    () => (weekly ? window.deeri.asana.repeatCheck({ floor, roomGid, day, startMin, endMin, repeat: asked }) : Promise.resolve(ok(NO_DAYS))),
    weekly ? JSON.stringify([floor, roomGid, day, startMin, endMin, asked]) : 'once',
  );

  const days = load.data ?? NO_DAYS;
  const freeCount = days.filter((entry) => entry.state === 'free').length;
  const shown = paginate(days, page, PAGE_ROWS);
  const firstWeekday = weekdayOf(day);
  /** 첫 날이 주말이면 그 요일도 (끌 수 없는 채로) 보여 준다. */
  const weekdayButtons = PICKABLE_WEEKDAYS.some((weekday) => weekday === firstWeekday)
    ? PICKABLE_WEEKDAYS
    : [...PICKABLE_WEEKDAYS, firstWeekday];

  const change = (next: AsanaRepeat): void => {
    setRepeat(next);
    setPage(1);
  };
  const changeWeeks = (delta: number): void => {
    const weeks = Math.min(Math.max(repeat.weeks + delta, 1), REPEAT_WEEKS_MAX);
    if (weeks !== repeat.weeks) change({ ...repeat, weeks });
  };

  return (
    <div className="stack">
      <div className="stack stack-tight">
        <FormTitle title={TITLE} level={2} />
        <InfoRows
          rows={[
            { label: '회의실', value: `${floorLabel(floor)} · ${slot.roomName}` },
            { label: '시간', value: `${formatMin(startMin)} – ${formatMin(endMin)}` },
            { label: '첫 날', value: dayLabel(day) },
          ]}
        />
      </div>
      <div className="repeat-row">
        <span className="repeat-label">반복</span>
        <span className="asana-seg" role="group" aria-label="반복">
          <button type="button" className="asana-seg-btn" aria-pressed={!weekly} onClick={() => setWeekly(false)}>
            안 함
          </button>
          <button type="button" className="asana-seg-btn" aria-pressed={weekly} onClick={() => setWeekly(true)}>
            매주
          </button>
        </span>
      </div>
      {weekly ? (
        <>
          <div className="repeat-row">
            <span className="repeat-label">요일</span>
            <span className="repeat-days" role="group" aria-label="요일">
              {weekdayButtons.map((weekday) => (
                <button
                  type="button"
                  key={weekday}
                  className="repeat-day"
                  aria-pressed={repeat.weekdays.includes(weekday)}
                  // 첫 날의 요일은 뺄 수 없다.
                  {...whyProps(weekday === firstWeekday, WHY.repeatFirstDay)}
                  onClick={() => change(toggleWeekday(repeat, weekday, day))}
                >
                  {weekdayName(weekday)}
                </button>
              ))}
            </span>
          </div>
          <div className="repeat-row">
            <span className="repeat-label">기간</span>
            <span className="repeat-weeks">
              <button type="button" className="pager-btn" aria-label="한 주 줄이기" disabled={repeat.weeks <= 1} onClick={() => changeWeeks(-1)}>
                <PixelIcon name="prev" scale={1} />
              </button>
              <span className="repeat-weeks-value" aria-live="polite">
                {repeat.weeks}주
              </span>
              <button
                type="button"
                className="pager-btn"
                aria-label="한 주 늘리기"
                disabled={repeat.weeks >= REPEAT_WEEKS_MAX}
                onClick={() => changeWeeks(1)}
              >
                <PixelIcon name="next" scale={1} />
              </button>
            </span>
            <span className="welfare-small">{dayLabel(repeatUntil(day, repeat))}까지</span>
          </div>
          <LoadGuard empty={load.data === null} loading={load.loading} error={load.error} onRetry={load.reload}>
            <div className="stack stack-tight">
              <ListHead title={`예약할 날 · ${days.length}번 중 ${freeCount}번 가능`} live>
                <Pager page={shown.page} pageCount={shown.pageCount} onChange={setPage} label="예약할 날" />
              </ListHead>
              <ul className="repeat-list">
                {shown.items.map((entry) => (
                  <li className="repeat-item" key={entry.day} data-state={entry.state}>
                    <span className="repeat-date">{dayLabel(entry.day)}</span>
                    <span className="repeat-clash asana-ellipsis">{clashNote(entry)}</span>
                    <span className="repeat-tag">{STATE_TAGS[entry.state]}</span>
                  </li>
                ))}
              </ul>
            </div>
          </LoadGuard>
        </>
      ) : (
        <p className="asana-hint">{dayLabel(day)} 하루만 예약합니다</p>
      )}
      <div className="verify-actions">
        <p className="verify-stored">{weekly ? SKIP_NOTE : '반복하지 않습니다'}</p>
        <Button onClick={guard.requestClose}>취소</Button>
        <Button
          variant="primary"
          // 예약할 수 있는 날이 하나도 없으면 적용할 것이 없다.
          disabled={weekly && (!current || load.data === null || freeCount === 0)}
          why={load.data === null ? WHY.loading : WHY.repeatNoDay}
          onClick={() => onApply(weekly ? repeat : null)}
        >
          적용
        </Button>
      </div>
    </div>
  );
}
