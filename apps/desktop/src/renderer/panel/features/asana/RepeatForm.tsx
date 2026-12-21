import { useState } from 'react';
import { floorLabel, REPEAT_LIMITS, type AsanaRepeat, type AsanaRepeatClash } from '../../../../common/asana';
import {
  defaultRepeat,
  mayFallOnWeekend,
  nthOf,
  ordinalName,
  PICKABLE_WEEKDAYS,
  repeatKind,
  repeatLabel,
  toggleWeekday,
  weekdayName,
  weekdayOf,
  type RepeatKind,
} from '../../../../common/asana-repeat';
import { dayLabel, formatMin } from '../../../../common/asana-time';
import { ok } from '../../../../common/result';
import { paginate } from '../../../shared/paginate';
import { PixelIcon } from '../../../shared/sprite/PixelIcon';
import { Button } from '../../../shared/ui/Button';
import { FormTitle } from '../../../shared/ui/FormTitle';
import { ListHead } from '../../../shared/ui/ListHead';
import { Pager } from '../../../shared/ui/Pager';
import { useDiscardGuard } from '../../../shared/ui/useDiscardGuard';
import type { Navigate } from '../../router';
import { WHY, whyProps } from '../../why';
import { InfoRows, LoadGuard } from '../welfare/parts';
import type { BookingSlot } from './BookingForm';
import { useAsanaLoad, useSettled } from './useAsana';

export interface RepeatFormProps {
  navigate: Navigate;
  slot: BookingSlot;
  /** 지금 정해 둔 반복. 없으면 null */
  value: AsanaRepeat | null;
  /** 고치는 중인 내 예약: 그 예약의 자리는 겹치는 것으로 치지 않는다. */
  ignoreGid: string | null;
  onApply: (repeat: AsanaRepeat | null) => void;
  onCancel: () => void;
}

type Choice = RepeatKind | 'none';

/** 탭의 차례. 네 칸씩 두 줄이고, 마지막 「사용자 지정」은 두 칸을 쓴다. */
const CHOICES: readonly { id: Choice; label: string }[] = [
  { id: 'none', label: '안 함' },
  { id: 'daily', label: '매일' },
  { id: 'weekly', label: '매주' },
  { id: 'monthly', label: '매월' },
  { id: 'yearly', label: '매년' },
  { id: 'periodic', label: '정기적으로' },
  { id: 'custom', label: '사용자 지정' },
];
const PAGE_ROWS = 3;
/** 고르고 이만큼 잠잠하면 겹치는 날을 묻는다. */
const CHECK_DELAY_MS = 350;
const NO_CLASHES: readonly AsanaRepeatClash[] = [];
const TITLE = '반복 설정';
const WEEKEND_HINT = '주말이 포함된 날짜가 있을 수 있습니다';
const NO_CLASH_TEXT = `앞으로 ${REPEAT_LIMITS.horizonMonths}개월 동안 겹치는 회의가 없습니다`;
/** 이 날짜부터는 없는 달이 있다. */
const SHORT_MONTH_DATE = 29;

const dateOf = (day: string): number => Number(day.slice(-2));

interface StepProps {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}

/** ◀ 3 ▶ : 하나씩 늘리고 줄인다. */
function Step({ label, value, min, max, onChange }: StepProps) {
  return (
    <>
      <button type="button" className="pager-btn" aria-label={`${label} 줄이기`} disabled={value <= min} onClick={() => onChange(value - 1)}>
        <PixelIcon name="prev" scale={1} />
      </button>
      <span className="repeat-step-value" aria-live="polite">
        {value}
      </span>
      <button type="button" className="pager-btn" aria-label={`${label} 늘리기`} disabled={value >= max} onClick={() => onChange(value + 1)}>
        <PixelIcon name="next" scale={1} />
      </button>
    </>
  );
}

interface WeekdaysProps {
  weekdays: readonly number[];
  firstDay: string;
  onChange: (weekdays: readonly number[]) => void;
}

/** 요일: 월~금. 첫 날의 요일은 끌 수 없다. 이미 주말이 걸려 있으면 그 요일도 보여 준다. */
function Weekdays({ weekdays, firstDay, onChange }: WeekdaysProps) {
  const first = weekdayOf(firstDay);
  const shown = [...new Set([...PICKABLE_WEEKDAYS, ...weekdays, first])].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
  return (
    <div className="repeat-field">
      <span className="repeat-caption">요일</span>
      <div className="repeat-grid" role="group" aria-label="요일" style={{ gridTemplateColumns: `repeat(${shown.length}, 1fr)` }}>
        {shown.map((weekday) => (
          <button
            type="button"
            key={weekday}
            className="repeat-cell"
            aria-pressed={weekdays.includes(weekday)}
            {...whyProps(weekday === first && weekdays.includes(weekday), WHY.repeatFirstDay)}
            onClick={() => onChange(toggleWeekday(weekdays, weekday, firstDay))}
          >
            {weekdayName(weekday)}
          </button>
        ))}
      </div>
    </div>
  );
}

interface OptionsProps {
  kind: RepeatKind;
  repeat: AsanaRepeat;
  day: string;
  onChange: (repeat: AsanaRepeat) => void;
}

/** 고른 종류에 딸린 값들 */
function Options({ kind, repeat, day, onChange }: OptionsProps) {
  const weekday = weekdayOf(day);
  if (kind === 'weekly' && repeat.type === 'weekly') {
    return <Weekdays weekdays={repeat.weekdays} firstDay={day} onChange={(weekdays) => onChange({ ...repeat, weekdays: [...weekdays] })} />;
  }
  if (kind === 'monthly' && (repeat.type === 'monthlyWeekday' || repeat.type === 'monthlyDate')) {
    return (
      <div className="repeat-field">
        <span className="repeat-caption">{repeat.every === 1 ? '매월' : `${repeat.every}개월마다`}</span>
        <div className="repeat-grid" role="group" aria-label="매월" style={{ gridTemplateColumns: 'repeat(2, 1fr)' }}>
          <button
            type="button"
            className="repeat-cell"
            aria-pressed={repeat.type === 'monthlyWeekday'}
            onClick={() => onChange({ type: 'monthlyWeekday', weekday, nth: nthOf(day), every: repeat.every })}
          >
            {ordinalName(nthOf(day))} {weekdayName(weekday)}요일
          </button>
          <button
            type="button"
            className="repeat-cell"
            aria-pressed={repeat.type === 'monthlyDate'}
            onClick={() => onChange({ type: 'monthlyDate', date: dateOf(day), every: repeat.every })}
          >
            {dateOf(day)}일
          </button>
        </div>
      </div>
    );
  }
  if (kind === 'periodic' && repeat.type === 'periodic') {
    return (
      <div className="repeat-line">
        <span>끝난 뒤</span>
        <Step label="날 수" value={repeat.days} min={1} max={REPEAT_LIMITS.periodicDaysMax} onChange={(days) => onChange({ type: 'periodic', days })} />
        <span>일마다</span>
      </div>
    );
  }
  if (kind === 'custom' && (repeat.type === 'weekly' || repeat.type === 'monthlyDate')) {
    const weeks = repeat.type === 'weekly';
    return (
      <>
        <div className="repeat-line">
          <span>매</span>
          <Step label="간격" value={repeat.every} min={1} max={REPEAT_LIMITS.everyMax} onChange={(every) => onChange({ ...repeat, every })} />
          <div className="repeat-grid repeat-unit" role="group" aria-label="단위">
            <button type="button" className="repeat-cell" aria-pressed={weeks} onClick={() => onChange({ type: 'weekly', weekdays: [weekday], every: repeat.every })}>
              주
            </button>
            <button
              type="button"
              className="repeat-cell"
              aria-pressed={!weeks}
              onClick={() => onChange({ type: 'monthlyDate', date: dateOf(day), every: repeat.every })}
            >
              개월
            </button>
          </div>
          <span>마다</span>
          {!weeks && <span className="repeat-line-end">{repeat.date}일</span>}
        </div>
        {weeks && <Weekdays weekdays={repeat.weekdays} firstDay={day} onChange={(weekdays) => onChange({ ...repeat, weekdays: [...weekdays] })} />}
      </>
    );
  }
  // 매일과 매년은 더 고를 것이 없다: 무엇이 저장되는지만 적는다.
  return <p className="repeat-line">{repeatLabel(repeat, day)}</p>;
}

function hintOf(repeat: AsanaRepeat): string | null {
  if (!mayFallOnWeekend(repeat)) return null;
  if (repeat.type === 'monthlyDate' && repeat.date >= SHORT_MONTH_DATE) {
    return `${repeat.date}일이 없는 달은 마지막 날 · ${WEEKEND_HINT}`;
  }
  return WEEKEND_HINT;
}

/** 반복 설정: 아사나의 「반복으로 설정」과 같은 종류를 고른다. 앞으로 석 달 동안 다른 회의와 겹치면 적용할 수 없다. */
export function RepeatForm({ navigate, slot, value, ignoreGid, onApply, onCancel }: RepeatFormProps) {
  const { floor, roomGid, day, startMin, endMin } = slot;
  const [choice, setChoice] = useState<Choice>(() => (value ? repeatKind(value) : 'none'));
  const [repeat, setRepeat] = useState<AsanaRepeat>(() => value ?? defaultRepeat('weekly', day));
  const [page, setPage] = useState(1);
  // 반복 설정은 예약 폼으로 돌아갈 뿐 버려지는 입력이 없다. Esc가 패널이 아니라 이 단계를 닫게만 한다.
  const guard = useDiscardGuard({ dirty: false, onClose: onCancel });

  const repeating = choice !== 'none';
  const asked = useSettled(repeat, CHECK_DELAY_MS);
  /** 화면의 목록이 지금 고른 반복의 것인지 */
  const current = asked === repeat;
  const load = useAsanaLoad<readonly AsanaRepeatClash[]>(
    navigate,
    () =>
      repeating
        ? window.deeri.asana.repeatCheck({ floor, roomGid, day, startMin, endMin, repeat: asked, ignoreGid })
        : Promise.resolve(ok(NO_CLASHES)),
    repeating ? JSON.stringify([floor, roomGid, day, startMin, endMin, asked, ignoreGid]) : 'once',
  );
  const clashes = load.data ?? NO_CLASHES;
  const shown = paginate(clashes, page, PAGE_ROWS);
  const checked = current && load.data !== null && !load.loading;
  const blocked = repeating && checked && clashes.length > 0;
  const hint = repeating ? hintOf(repeat) : null;

  const change = (next: AsanaRepeat): void => {
    setRepeat(next);
    setPage(1);
  };
  const choose = (next: Choice): void => {
    setChoice(next);
    if (next === 'none' || next === choice) return;
    // 지금 값이 그 탭에 맞으면 그대로 두고, 아니면 첫 날에 맞춘 값으로 시작한다.
    change(repeatKind(repeat) === next ? repeat : defaultRepeat(next, day));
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
      <div className="repeat-field">
        <span className="repeat-caption">반복</span>
        <div className="repeat-grid repeat-kinds" role="group" aria-label="반복">
          {CHOICES.map((entry) => (
            <button type="button" key={entry.id} className="repeat-cell" aria-pressed={entry.id === choice} onClick={() => choose(entry.id)}>
              {entry.label}
            </button>
          ))}
        </div>
      </div>
      {repeating ? (
        <>
          <Options kind={choice} repeat={repeat} day={day} onChange={change} />
          {hint && <p className="repeat-hint">{hint}</p>}
          <LoadGuard empty={load.data === null} loading={load.loading} error={load.error} onRetry={load.reload}>
            <div className="stack stack-tight">
              <ListHead title={clashes.length > 0 ? `겹치는 날 · ${clashes.length}번` : '겹치는 날 · 없음'} live>
                <Pager page={shown.page} pageCount={shown.pageCount} onChange={setPage} label="겹치는 날" />
              </ListHead>
              <ul className="repeat-list">
                {clashes.length === 0 && <li className="repeat-none">{NO_CLASH_TEXT}</li>}
                {shown.items.map((entry) => (
                  <li className="repeat-item" key={entry.day}>
                    <span className="repeat-date">{dayLabel(entry.day)}</span>
                    <span className="repeat-clash asana-ellipsis" title={`${entry.title} · ${entry.ownerName}`}>
                      {entry.title} · {entry.ownerName}
                    </span>
                    <span className="repeat-tag">겹침</span>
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
        <p className="verify-stored">
          {!repeating ? '반복하지 않습니다' : blocked ? '겹치는 날이 있어 반복할 수 없습니다' : '끝나는 날 없이 반복합니다'}
        </p>
        <Button onClick={guard.requestClose}>취소</Button>
        <Button
          variant="primary"
          // 겹치는 날이 하나라도 있으면 반복할 수 없다. 확인이 끝나기 전에도 적용하지 않는다.
          disabled={repeating && (!checked || blocked)}
          why={blocked ? WHY.repeatClash : WHY.loading}
          onClick={() => onApply(repeating ? repeat : null)}
        >
          적용
        </Button>
      </div>
    </div>
  );
}
