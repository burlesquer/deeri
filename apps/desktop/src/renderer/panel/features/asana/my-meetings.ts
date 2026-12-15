import { floorLabel, NO_OWNER_NAME, shortRoomName, type AsanaBooking } from '../../../../common/asana';
import { dayLabel, formatMin } from '../../../../common/asana-time';

/** 탭 이름. 내가 담당자인 예약뿐 아니라 참석자로 들어 있는 남의 회의도 담는다. */
export const MY_MEETINGS_LABEL = '내 회의';
/** 탭의 느낌표가 뜻하는 말. 펫 메뉴의 느낌표(ASANA_NEWS_LABEL)와 같은 말이다. */
export const NEW_MEETINGS_LABEL = '새로 참석하게 된 회의가 있습니다';
/** 줄의 느낌표가 뜻하는 말 */
export const NEW_MEETING_LABEL = '새 회의';

const ATTENDEES_SHOWN = 3;

/** 내 회의 목록에서 남의 회의에 덧붙이는 담당자 표시. 내가 담당자면 붙이지 않는다(null). */
export function ownerNote(booking: Pick<AsanaBooking, 'mine' | 'ownerName'>): string | null {
  if (booking.mine) return null;
  return booking.ownerName === NO_OWNER_NAME ? NO_OWNER_NAME : `담당 ${booking.ownerName}`;
}

/** 회의 내용의 둘째 줄: '오늘 · 17층 · NAVY · 16:00 – 17:00' */
export function meetingWhere(
  booking: Pick<AsanaBooking, 'day' | 'floor' | 'roomName' | 'startMin' | 'endMin'>,
  today: string,
): string {
  const day = booking.day === today ? '오늘' : dayLabel(booking.day);
  return `${day} · ${floorLabel(booking.floor)} · ${shortRoomName(booking.roomName)} · ${formatMin(booking.startMin)} – ${formatMin(booking.endMin)}`;
}

/** '김하늘, 박서연, 홍길동 외 2명'. 한 줄에 들어가게 앞의 몇 사람만 적는다. */
export function attendeeSummary(booking: Pick<AsanaBooking, 'attendees'>): string {
  const names = booking.attendees.map((person) => person.name);
  if (names.length === 0) return '없음';
  const rest = names.length - ATTENDEES_SHOWN;
  return `${names.slice(0, ATTENDEES_SHOWN).join(', ')}${rest > 0 ? ` 외 ${rest}명` : ''}`;
}

/**
 * 느낌표를 붙일 회의. 서버가 아직 안 봤다고 한 것에서, 이 화면에서 방금 눌러 본 것을 뺀다:
 * 눌러 본 직후에 늦게 도착한 옛 답이 느낌표를 되살리지 않는다.
 */
export function freshGids(unseen: readonly string[] | null, opened: ReadonlySet<string>): ReadonlySet<string> {
  return new Set((unseen ?? []).filter((gid) => !opened.has(gid)));
}
