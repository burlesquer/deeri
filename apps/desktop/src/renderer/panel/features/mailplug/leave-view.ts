import {
  MAILPLUG_LIMITS,
  MAILPLUG_MONTH_REACH,
  type LeaveState,
  type MailplugDoc,
  type MailplugLine,
  type MailplugPerson,
} from '../../../../common/mailplug';
import { formatAmount, leaveLabel } from '../../../../common/mailplug-leave';

/** 연차 화면의 계산. (순수 함수) */
export type DocFilter = 'all' | LeaveState;
export const DOC_FILTERS: readonly DocFilter[] = ['all', 'wait', 'approve', 'reject'];
export const DOC_FILTER_LABELS: Readonly<Record<DocFilter, string>> = { all: '전체', wait: '결재 대기', approve: '승인', reject: '반려' };

export const filterDocs = (docs: readonly MailplugDoc[], filter: DocFilter): readonly MailplugDoc[] =>
  filter === 'all' ? docs : docs.filter((doc) => doc.state === filter);

export const docCount = (docs: readonly MailplugDoc[], filter: DocFilter): number => filterDocs(docs, filter).length;

/** '연차 · 종일 · 1d · 김하늘 → 박서연' */
export function docSummary(doc: MailplugDoc): string {
  const line = doc.approvers.join(' → ');
  return [leaveLabel(doc.form, doc.kind), formatAmount(doc.spendSec), line].filter(Boolean).join(' · ');
}

export const personLabel = (person: MailplugPerson): string => [person.name, person.position].filter(Boolean).join(' ');

/** 이름, 직위, 소속에 찾는 말이 들어 있는 구성원. 찾는 말이 없으면 모두 */
export function filterPeople(people: readonly MailplugPerson[], query: string): readonly MailplugPerson[] {
  const wanted = query.trim().toLowerCase();
  if (!wanted) return people;
  return people.filter((person) => [person.name, person.position, person.department].some((text) => text.toLowerCase().includes(wanted)));
}

export type LineRole = 'approvers' | 'references';
const ROLE_LIMITS: Readonly<Record<LineRole, number>> = {
  approvers: MAILPLUG_LIMITS.approversMax,
  references: MAILPLUG_LIMITS.referencesMax,
};

export const inRole = (line: MailplugLine, person: MailplugPerson, role: LineRole): boolean =>
  line[role].some((entry) => entry.userid === person.userid);

/** 그 자리에 더 넣을 수 있는지 */
export const roleFull = (line: MailplugLine, role: LineRole): boolean => line[role].length >= ROLE_LIMITS[role];

const without = (people: readonly MailplugPerson[], person: MailplugPerson): readonly MailplugPerson[] =>
  people.filter((entry) => entry.userid !== person.userid);

/**
 * 결재/참조를 켜거나 끈다. 한 사람이 결재이면서 참조일 수 있다(메일플러그도 받는다).
 * 자리가 꽉 찼으면 그대로 둔다. 결재는 넣은 순서가 곧 결재 순서다.
 */
export function toggleRole(line: MailplugLine, person: MailplugPerson, role: LineRole): MailplugLine {
  if (inRole(line, person, role)) return { ...line, [role]: without(line[role], person) };
  if (roleFull(line, role)) return line;
  return { ...line, [role]: [...line[role], person] };
}

export const lineSummary = (line: MailplugLine): string =>
  `결재선 · 결재 ${line.approvers.length}명(필수)${line.references.length ? ` · 참조 ${line.references.length}명` : ''}`;

const monthIndex = (month: string): number => Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1;

/** 이번 달에서 앞뒤로 볼 수 있는 범위 안인지 */
export const monthInReach = (month: string, thisMonth: string): boolean =>
  Math.abs(monthIndex(month) - monthIndex(thisMonth)) <= MAILPLUG_MONTH_REACH;

/** '2026.12.10 10:12' → '10:12' */
export const timeOf = (dateTime: string): string => dateTime.slice(-5);
