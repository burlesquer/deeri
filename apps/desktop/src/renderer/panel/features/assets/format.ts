/** 팀 자산 화면의 날짜 문구. (순수 계산) 한국 시간 기준이다. */
const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

/** ISO 시각을 한국 시간 '12월 9일'로. 해석할 수 없으면 '-' */
export function kstMonthDay(iso: string | null): string {
  if (!iso) return '-';
  const time = new Date(iso).getTime();
  if (Number.isNaN(time)) return '-';
  const shifted = new Date(time + KST_OFFSET_MS);
  return `${shifted.getUTCMonth() + 1}월 ${shifted.getUTCDate()}일`;
}

/** ISO 시각을 한국 시간 '12월 9일 17:00'로. 해석할 수 없으면 '-' */
export function kstMonthDayTime(iso: string | null): string {
  const day = kstMonthDay(iso);
  if (iso === null || day === '-') return '-';
  return `${day} ${new Date(new Date(iso).getTime() + KST_OFFSET_MS).toISOString().slice(11, 16)}`;
}

/** 취합을 부르는 이름: 알림을 보낸 날로 부른다. (예: "12월 9일 취합") */
export const collectionName = (collection: { requestedAt: string }): string =>
  `${kstMonthDay(collection.requestedAt)} 취합`;
