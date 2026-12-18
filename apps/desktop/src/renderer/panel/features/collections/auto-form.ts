import {
  AUTO_COLLECTION_LIMITS,
  autoCollectionSchema,
  type AutoCollectionCycle,
  type AutoCollectionDto,
  type AutoCollectionPersonDto,
  type AutoCollectionSettings,
} from '@deeri/shared';
import type { SelectOption } from '../../../shared/ui/select-options';
import { deadlineLabel } from '../weekly-report/week';
import { isPicked, type Picks, type RequestPerson } from './request-people';

/** 자동 취합 요청 탭의 폼. (순수 계산) 날짜를 아직 고르지 않았으면 date가 ''다. */
export interface AutoForm extends Omit<AutoCollectionSettings, 'enabled' | 'userIds' | 'date'> {
  date: string;
}

export const CYCLE_TABS: readonly { id: AutoCollectionCycle; label: string }[] = [
  { id: 'weekly', label: '매주' },
  { id: 'monthly', label: '매월' },
  { id: 'once', label: '지정' },
];

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'] as const;
/** 월요일부터 */
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;
const numbers = (from: number, to: number): readonly number[] => Array.from({ length: to - from + 1 }, (_, index) => from + index);

const weekdayName = (weekday: number): string => `${WEEKDAYS[weekday] ?? ''}요일`;
const deadlineDayName = (days: number): string => (days === 0 ? '보낸 날' : `${days}일 뒤`);

export const WEEKDAY_OPTIONS: readonly SelectOption[] = WEEK_ORDER.map((weekday) => ({ value: String(weekday), label: weekdayName(weekday) }));
export const MONTH_DAY_OPTIONS: readonly SelectOption[] = numbers(1, AUTO_COLLECTION_LIMITS.monthDayMax).map((day) => ({
  value: String(day),
  label: `${day}일`,
}));
export const DEADLINE_DAY_OPTIONS: readonly SelectOption[] = numbers(0, AUTO_COLLECTION_LIMITS.deadlineDaysMax).map((days) => ({
  value: String(days),
  label: deadlineDayName(days),
}));

export const formOf = ({ cycle, weekday, monthDay, date, time, deadlineDays, deadlineTime }: AutoCollectionDto): AutoForm => ({
  cycle,
  weekday,
  monthDay,
  date: date ?? '',
  time,
  deadlineDays,
  deadlineTime,
});

/** 고른 사람. 모두에게 보내는 설정이면 비어 있다: 고르지 않은 사람은 고른 것으로 친다. */
export const picksOf = ({ userIds, people }: Pick<AutoCollectionDto, 'userIds' | 'people'>): Picks =>
  userIds === null ? new Map() : new Map(people.map(({ userId }) => [userId, userIds.includes(userId)]));

/** 사람 고르기에 넣을 목록. 지금 캡처가 없는 사람도 고를 수 있다: 보낼 때 캡처가 있으면 보낸다. */
export const autoPeople = (people: readonly AutoCollectionPersonDto[]): readonly RequestPerson[] =>
  people.map(({ userId, nickname, name }) => ({ userId, nickname, name, status: null, signedAt: null }));

/** 줄의 오른쪽 글 (복후비만): 지금 캡처가 있는지 */
export function captureStateOf(people: readonly AutoCollectionPersonDto[]): (person: RequestPerson) => string | null {
  const byId = new Map(people.map((person) => [person.userId, person.noCapture]));
  return ({ userId }) => {
    const noCapture = byId.get(userId);
    if (noCapture === undefined) return null;
    return noCapture ? '지금 캡처 없음' : '캡처 있음';
  };
}

const isChosen = (picks: Picks) => (person: RequestPerson): boolean => isPicked(person, picks, false);

export type AutoCheck = { ok: true; data: AutoCollectionSettings } | { ok: false; message: string };

/** 저장할 값. 모두 골랐으면 userIds를 null로 보낸다: 새로 들어온 팀원에게도 보낸다. */
export function toSettings(form: AutoForm, people: readonly RequestPerson[], picks: Picks): AutoCheck {
  const chosen = people.filter(isChosen(picks));
  if (chosen.length === 0) return { ok: false, message: '서명을 요청할 사람을 골라 주세요.' };
  const userIds = chosen.length === people.length ? null : chosen.map(({ userId }) => userId);
  const parsed = autoCollectionSchema.safeParse({ ...form, date: form.date || null, enabled: true, userIds });
  if (parsed.success) return { ok: true, data: parsed.data };
  return { ok: false, message: parsed.error.issues[0]?.message ?? '입력한 값을 확인해 주세요.' };
}

/** 끌 때 보내는 값: 나머지 설정은 저장돼 있던 그대로 둔다. */
export const turnedOff = ({ nextAt: _nextAt, people: _people, ...settings }: AutoCollectionDto): AutoCollectionSettings => ({
  ...settings,
  enabled: false,
});

/** 저장된 설정의 다음 보내는 때. 꺼져 있으면 null */
export const nextLine = (auto: Pick<AutoCollectionDto, 'enabled' | 'nextAt'>): string | null =>
  auto.enabled && auto.nextAt !== null ? `다음 요청 ${deadlineLabel(auto.nextAt)}` : null;

/** 취합 카드에 적는 줄. 꺼져 있으면 null */
export const autoCardNote = (auto: Pick<AutoCollectionDto, 'enabled' | 'nextAt'> | null): string | null => {
  const next = auto && nextLine(auto);
  return next === null ? null : `자동 요청 켜짐 · ${next}`;
};
