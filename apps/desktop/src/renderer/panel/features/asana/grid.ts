import { BOOKING_STEP_MIN, DAY_END_MIN, DAY_START_MIN } from '../../../../common/asana';

/**
 * 타임테이블의 칸 계산. (순수 계산) 시각은 모두 자정부터 센 분이다.
 * 30분 보기는 하루(09~19시)를 한 화면에, 10분 보기는 3시간씩 쪽으로 넘겨 본다. 고르는 단위는 언제나 10분이다.
 */
export const ZOOMS = [30, 10] as const;
export type Zoom = (typeof ZOOMS)[number];

/** 10분 보기에서 한 쪽에 담는 시간 */
export const FINE_WINDOW_MIN = 180;
const WIDE_ROW_PX = 21;
const FINE_ROW_PX = 23;
/** 안내나 오류가 떠 자리가 모자랄 때의 칸 높이 */
const COMPACT_WIDE_ROW_PX = 16;
const COMPACT_FINE_ROW_PX = 18;
const LAST_FINE_START = DAY_END_MIN - FINE_WINDOW_MIN;

export const FINE_PAGE_COUNT = Math.ceil((DAY_END_MIN - DAY_START_MIN) / FINE_WINDOW_MIN);

export interface GridView {
  /** 맨 위 칸의 시각 */
  start: number;
  /** 한 칸의 길이(분) */
  unit: number;
  /** 칸 수 */
  count: number;
  rowPx: number;
}

export interface Range {
  startMin: number;
  endMin: number;
}

const clampPage = (page: number): number => Math.min(Math.max(Math.floor(page), 0), FINE_PAGE_COUNT - 1);

export function gridView(zoom: Zoom, page: number, compact = false): GridView {
  if (zoom === 30) {
    return { start: DAY_START_MIN, unit: 30, count: (DAY_END_MIN - DAY_START_MIN) / 30, rowPx: compact ? COMPACT_WIDE_ROW_PX : WIDE_ROW_PX };
  }
  // 마지막 쪽은 19시에 끝나도록 당겨, 쪽마다 칸 수가 같게 한다.
  const start = Math.min(DAY_START_MIN + clampPage(page) * FINE_WINDOW_MIN, LAST_FINE_START);
  return { start, unit: 10, count: FINE_WINDOW_MIN / 10, rowPx: compact ? COMPACT_FINE_ROW_PX : FINE_ROW_PX };
}

export const viewEnd = (view: GridView): number => view.start + view.unit * view.count;

/** 그 시각이 들어 있는 10분 보기의 쪽 */
export const pageOf = (min: number): number => clampPage((min - DAY_START_MIN) / FINE_WINDOW_MIN);

export const isFree = (busy: readonly Range[], startMin: number, endMin: number): boolean =>
  busy.every((range) => range.endMin <= startMin || range.startMin >= endMin);

/** 예약 하나가 차지한 자리와 시간 */
export interface BookedRange extends Range {
  gid: string;
  roomGid: string;
}

/**
 * 새로 받은 그날의 예약으로 다시 본다: 고른 자리의 그 시간을 다른 회의가 차지했는지.
 * ignoreGid는 옮기는 중인 내 예약(그 예약의 지금 시간은 비어 있는 것으로 본다).
 */
export const isTaken = (
  bookings: readonly BookedRange[],
  picked: Range & { roomGid: string },
  ignoreGid: string | null,
): boolean =>
  !isFree(
    bookings.filter((booking) => booking.roomGid === picked.roomGid && booking.gid !== ignoreGid),
    picked.startMin,
    picked.endMin,
  );

const stepUp = (min: number): number => Math.ceil(min / BOOKING_STEP_MIN) * BOOKING_STEP_MIN;
const stepDown = (min: number): number => Math.floor(min / BOOKING_STEP_MIN) * BOOKING_STEP_MIN;

/**
 * 빈 칸을 눌렀을 때의 선택. 칸 안에서 비어 있는 부분만 고른다(앞 회의가 끝난 뒤부터, 다음 회의가 시작하기 전까지).
 * 이미 고른 구간이 있고 그 시작보다 뒤의 칸을 누르면, 사이가 비어 있을 때 마감을 그 칸으로 옮긴다:
 * 구간 밖이면 늘어나고, 구간 안이면 줄어든다. 고를 수 없으면 null
 */
export function pickSlot(
  busy: readonly Range[],
  current: Range | null,
  slotStart: number,
  unit: number,
  /** 이 시각 이전에 끝나는 구간은 고를 수 없다(오늘의 지난 시간). 제한이 없으면 null */
  notBefore: number | null,
): Range | null {
  const slotEnd = Math.min(slotStart + unit, DAY_END_MIN);
  const startMin = stepUp(
    busy.reduce((start, range) => (range.startMin <= start && range.endMin > start ? range.endMin : start), slotStart),
  );
  if (startMin >= slotEnd) return null;
  const nextBusy = busy.reduce(
    (next, range) => (range.startMin >= startMin && range.startMin < next ? range.startMin : next),
    DAY_END_MIN,
  );
  const endMin = Math.min(slotEnd, stepDown(nextBusy));
  if (endMin - startMin < BOOKING_STEP_MIN) return null;
  if (notBefore !== null && endMin <= notBefore) return null;
  if (current && startMin > current.startMin && isFree(busy, current.startMin, endMin)) {
    return { startMin: current.startMin, endMin };
  }
  return { startMin, endMin };
}

/**
 * 방금 누른 칸에서 끌기 시작할 때의 기준 자리. picked는 그 누름으로 pickSlot이 돌려준 구간이다.
 * 새로 고른 것이면 누른 칸이고, 고른 구간을 이어 간 것이면 그 구간이 시작하는 시각(길이 0)이다:
 * 이어서 끌면 시작은 그대로 두고 마감만 커서를 따라 늘고 준다.
 */
export function dragAnchor(current: Range | null, picked: Range, slotStart: number): Range {
  const continued = current !== null && picked.startMin === current.startMin && slotStart > current.startMin;
  return continued ? { startMin: picked.startMin, endMin: picked.startMin } : picked;
}

/** 끄는 동안: 기준 자리부터 커서가 있는 칸까지를 고른다. 되돌아오면 줄어든다. 사이에 회의가 있으면 null */
export function dragTo(busy: readonly Range[], anchor: Range, slotStart: number, unit: number): Range | null {
  const next: Range = {
    startMin: Math.min(anchor.startMin, slotStart),
    endMin: Math.max(anchor.endMin, Math.min(slotStart + unit, DAY_END_MIN)),
  };
  return isFree(busy, next.startMin, next.endMin) ? next : null;
}

/** 시작이나 마감을 옮긴다(10분 단위). 범위를 벗어나거나 다른 회의와 겹치면 null */
export function adjustRange(
  busy: readonly Range[],
  current: Range,
  startDelta: number,
  endDelta: number,
  /** 이 시각 이전에 끝나게는 옮길 수 없다(오늘의 지난 시간). 제한이 없으면 null */
  notBefore: number | null = null,
): Range | null {
  const next = { startMin: current.startMin + startDelta, endMin: current.endMin + endDelta };
  if (notBefore !== null && next.endMin <= notBefore) return null;
  if (next.startMin < DAY_START_MIN || next.endMin > DAY_END_MIN) return null;
  if (next.endMin - next.startMin < BOOKING_STEP_MIN) return null;
  return isFree(busy, next.startMin, next.endMin) ? next : null;
}

export interface Box {
  top: number;
  height: number;
}

/** 구간이 지금 보이는 창에서 차지하는 자리(px). 창 밖이면 null */
export function clipBox(view: GridView, startMin: number, endMin: number): Box | null {
  const from = Math.max(startMin, view.start);
  const to = Math.min(endMin, viewEnd(view));
  if (to <= from) return null;
  const px = (min: number): number => Math.round(((min - view.start) / view.unit) * view.rowPx);
  // 위아래 1px씩 띄워 칸의 선과 붙지 않게 한다.
  return { top: px(from) + 1, height: Math.max(px(to) - px(from) - 2, 2) };
}

/** 통째로 지나간 칸인지. nowMin이 null이면 오늘이 아니다. */
export const isPastSlot = (slotStart: number, unit: number, nowMin: number | null): boolean =>
  nowMin !== null && slotStart + unit <= nowMin;

/** 지금 시각을 긋는 가로선의 자리(px). 창 밖이면 null */
export function linePx(view: GridView, min: number | null): number | null {
  if (min === null || min <= view.start || min >= viewEnd(view)) return null;
  return Math.round(((min - view.start) / view.unit) * view.rowPx);
}

/** 칸 위의 선: 정각은 실선, 그 사이는 점선, 맨 위는 없음 */
export const slotLine = (min: number, index: number): 'none' | 'hour' | 'minor' =>
  index === 0 ? 'none' : min % 60 === 0 ? 'hour' : 'minor';

/** 겹친 회의 가운데 누가 먼저인지 정할 때 보는 값 */
export interface Stacked extends Range {
  gid: string;
  /** 아직 작업이 없는 반복의 회차 */
  planned: boolean;
  /** 작업을 만든 시각(ISO). 모르면 null */
  createdAt: string | null;
}

/** 회의가 제자리에 그려지는 구간 */
export interface Block<T> extends Range {
  booking: T;
}

/** 먼저 잡힌 회의에 가려진 구간: 그 회의의 오른쪽 끝에 「+1」로 그린다. */
export interface Overlap<T> extends Range {
  booking: T;
  /** 먼저 잡혀 있던 회의 */
  over: T;
  /** 같은 시간에 가려진 회의가 여럿이면 왼쪽으로 한 칸씩 밀어 그린다(0부터). */
  lane: number;
}

export interface RoomLayout<T> {
  blocks: readonly Block<T>[];
  overlaps: readonly Overlap<T>[];
}

const touches = (a: Range, b: Range): boolean => a.startMin < b.endMin && b.startMin < a.endMin;
/** 만든 때를 모르는 회의는 맨 뒤로 보낸다. */
const UNKNOWN_CREATED = '\uffff';

/** 먼저 만든 회의가 앞이다. 같으면 진짜 작업, 이른 시각, gid 순서 */
const byPriority = (a: Stacked, b: Stacked): number =>
  (a.createdAt ?? UNKNOWN_CREATED).localeCompare(b.createdAt ?? UNKNOWN_CREATED) ||
  Number(a.planned) - Number(b.planned) ||
  a.startMin - b.startMin ||
  a.gid.localeCompare(b.gid);

/** 구간에서 다른 구간과 겹치는 부분을 뺀 나머지 */
const minus = (range: Range, hit: Range): Range[] =>
  [
    { startMin: range.startMin, endMin: Math.min(range.endMin, hit.startMin) },
    { startMin: Math.max(range.startMin, hit.endMin), endMin: range.endMin },
  ].filter((part) => part.endMin > part.startMin);

/**
 * 한 룸의 하루를 그릴 자리로 나눈다. 아사나에서는 같은 시간에 회의가 겹쳐 잡힐 수 있다:
 * 먼저 만든 회의를 제자리에 그리고, 나중 것은 겹친 만큼을 「+1」로, 겹치지 않은 나머지만 제자리에 그린다.
 */
export function layoutRoom<T extends Stacked>(bookings: readonly T[]): RoomLayout<T> {
  return [...bookings].sort(byPriority).reduce<RoomLayout<T>>(
    (layout, booking) => {
      const hits = layout.blocks.filter((block) => touches(block, booking));
      const overlaps = hits.reduce<readonly Overlap<T>[]>((known, hit) => {
        const part = { startMin: Math.max(hit.startMin, booking.startMin), endMin: Math.min(hit.endMin, booking.endMin) };
        const lane = known.filter((entry) => touches(entry, part)).length;
        return [...known, { booking, over: hit.booking, ...part, lane }];
      }, layout.overlaps);
      const rest = hits.reduce<Range[]>(
        (ranges, hit) => ranges.flatMap((range) => minus(range, hit)),
        [{ startMin: booking.startMin, endMin: booking.endMin }],
      );
      return { blocks: [...layout.blocks, ...rest.map((range) => ({ booking, ...range }))], overlaps };
    },
    { blocks: [], overlaps: [] },
  );
}
