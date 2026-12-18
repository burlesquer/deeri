import type { CollectionDto, CollectionLedgerKind, CollectionMemberDto, CollectionSignStatus } from '@deeri/shared';
import { collectionName, kstMonthDay } from '../assets/format';
import { deadlineLabel, kstParts } from '../weekly-report/week';
import { DEEMED_LABEL, remainingLabel } from '../welfare/sign-deadline';

export { ENDING_SOON_TEXT, remainingLabel } from '../welfare/sign-deadline';

/**
 * 취합 화면들의 문구. (순수 계산) 주간보고서·자산·복후비가 같은 말을 쓴다.
 * 취합의 상태는 서버가 말한 대로 따르고, 이 PC의 시계는 남은 시간 글에만 쓴다:
 * 시계가 앞서 가는 PC에서도 서버가 받아 주는 동안에는 서명할 수 있어야 한다.
 */
export const LEFT_TEXT = '팀을 나감';
/** 대상이 모두 서명하지 않고 팀을 나간 취합 */
const NO_TARGET_TEXT = '서명할 사람 없음';
const NAMES_SHOWN = 5;

type Counts = Pick<CollectionDto, 'state' | 'total' | 'signed'>;

const isEveryoneSigned = ({ total, signed }: Pick<Counts, 'total' | 'signed'>): boolean => total > 0 && signed >= total;

/** "5명 중 3명 서명" / 기한이 지났으면 "5명 중 3명 서명 · 자동 서명 2명" / "5명 모두 서명" */
export function signCountText(counts: Counts): string {
  if (counts.total === 0) return NO_TARGET_TEXT;
  if (isEveryoneSigned(counts)) return `${counts.total}명 모두 서명`;
  const count = `${counts.total}명 중 ${counts.signed}명 서명`;
  return counts.state === 'ended' ? `${count} · ${DEEMED_LABEL} ${counts.total - counts.signed}명` : count;
}

/** 이름을 정한 수까지 적고 나머지는 "외 N명"으로 줄인다. */
export function namesText(names: readonly string[], shown: number = NAMES_SHOWN): string {
  const rest = names.length - shown;
  return `${names.slice(0, shown).join(', ')}${rest > 0 ? ` 외 ${rest}명` : ''}`;
}

/** 서명하지 않은 사람. 서명하지 않고 팀을 나가 이름을 알 수 없는 사람은 수로 적는다. */
export function unsignedLine(names: readonly string[], { state, total, signed }: Counts): string {
  const gone = total - signed - names.length;
  const who = [names.length > 0 ? namesText(names) : null, gone > 0 ? `팀을 나간 ${gone}명` : null].filter(Boolean).join(' · ');
  return `${state === 'active' ? '아직 서명하지 않은 사람' : DEEMED_LABEL}: ${who}`;
}

/** "12월 17일 10:00" */
function momentLabel(iso: string): string {
  return [kstMonthDay(iso), kstParts(iso)?.time].filter(Boolean).join(' ');
}

/** "12월 17일 10:00 요청 · 기한 12월 18일(금) 17:30" */
export const requestLine = ({ requestedAt, deadline }: Pick<CollectionDto, 'requestedAt' | 'deadline'>): string =>
  `${momentLabel(requestedAt)} 요청 · 기한 ${deadlineLabel(deadline)}`;

// ---------- 팀원의 서명 상태 ----------

export type SignMark = 'ok' | 'alert';

/** 서명했으면 OK, 아직이면 느낌표. 대상이 아니거나 자동 서명이면 없다. */
export function signMark(status: CollectionSignStatus | null): SignMark | null {
  if (status === null || status === 'deemed') return null;
  return status === 'signed' ? 'ok' : 'alert';
}

/** "서명 완료 12월 17일" */
export const signedText = (signedAt: string | null): string => (signedAt === null ? '서명 완료' : `서명 완료 ${kstMonthDay(signedAt)}`);

export interface SignStateInput {
  status: CollectionSignStatus;
  signedAt: string | null;
  /** 다시 서명해 달라는 요청을 받고 아직 서명하지 않았다 */
  askedAgain?: boolean;
}

/** "서명 완료 12월 17일" / "서명 전" / "서명 전 · 다시 요청함" / "자동 서명" */
export function signStateText({ status, signedAt, askedAgain = false }: SignStateInput): string {
  if (status === 'signed') return signedText(signedAt);
  if (status === 'deemed') return DEEMED_LABEL;
  return askedAgain ? '서명 전 · 다시 요청함' : '서명 전';
}

/** 취합에서 받은 것을 열었는데 보여 줄 것이 없을 때. 취합 중이면 없어진 것이 아니라 아직 서명하지 않은 것이다. missing: 저장된 것이 없다는 말 */
export const emptyViewText = (status: CollectionSignStatus, missing: string): string =>
  status === 'pending' ? '아직 서명하지 않았습니다.' : missing;

/** 서명을 다 받지 못한 채 끝난 취합. 이제 새로 취합할 차례다. */
export const isLapsed = (collection: Counts | null): boolean =>
  collection?.state === 'ended' && collection.signed < collection.total;

/** 새로 취합할 차례일 때의 팀원 줄: "12월 17일 서명" / "자동 서명". 대상이 아니었으면 없다 */
export const lapsedStateText = ({ status, signedAt }: { status: CollectionSignStatus | null; signedAt: string | null }): string | null => {
  if (status === 'deemed') return DEEMED_LABEL;
  return status === 'signed' && signedAt !== null ? `${kstMonthDay(signedAt)} 서명` : null;
};

/**
 * 카드 아래 팀원 목록의 제목: 그 줄들이 어느 때의 것인지와 몇 명인지. "취합 요청 전 · 4명" / "취합 중 · 4명" / "취합 완료 · 4명"
 * 마감한 날은 바로 위 카드에 적혀 있어 다시 적지 않는다.
 */
export function listTitle(collection: Pick<CollectionDto, 'state'> | null, people: number): string {
  const when = collection?.state === 'ended' ? '취합 완료' : collection?.state === 'active' ? '취합 중' : '취합 요청 전';
  return `${when} · ${people}명`;
}

// ---------- 취합 카드 ----------

export interface CollectCard {
  /** alert: 느낌표(서명하지 않은 사람이 있다) / ok: 모두 서명 / null: 표시 없음 */
  mark: SignMark | null;
  lead: string;
  notes: readonly string[];
}

export interface CollectionCardOptions {
  /** 서명하지 않은 사람을 적은 줄 */
  who: string;
  /** 모두 서명한 뒤에 무엇이 서명을 푸는지. 풀리는 일이 없으면 null */
  signedNote: string | null;
  now: number;
}

/** 가장 최근 취합의 카드 */
export function collectionCard(collection: CollectionDto, { who, signedNote, now }: CollectionCardOptions): CollectCard {
  const count = signCountText(collection);
  const request = requestLine(collection);
  if (collection.total === 0) return { mark: null, lead: count, notes: ['요청받은 사람이 남아 있지 않습니다.', request] };
  if (collection.state === 'active') {
    return { mark: 'alert', lead: `${count} · ${remainingLabel(collection.deadline, now)}`, notes: [who, request] };
  }
  // 모두 서명했어도 기한 전이면, 더 요청하는 사람은 이 취합에 들어간다.
  if (isEveryoneSigned(collection) && collection.open) {
    return { mark: 'ok', lead: count, notes: [...(signedNote === null ? [] : [signedNote]), request] };
  }
  return {
    mark: isEveryoneSigned(collection) ? 'ok' : null,
    lead: `최근 취합 · ${kstMonthDay(collection.deadline)} 마감`,
    notes: [count, '「취합 요청」을 누르면 새로 취합합니다.'],
  };
}

/** 지난 취합(목록에서 고른 것)의 카드. notes: 그때의 엑셀에 대한 줄 */
export function pastCard(collection: CollectionDto, members: readonly CollectionMemberDto[], notes: readonly string[]): CollectCard {
  const request = requestLine(collection);
  if (collection.state === 'recalled') {
    return { mark: null, lead: '회수된 취합', notes: ['서명은 남아 있지 않습니다.', request] };
  }
  const unsigned = members.filter((member) => member.status !== 'signed').map((member) => member.nickname);
  const who = collection.signed >= collection.total ? [] : [unsignedLine(unsigned, collection)];
  // 목록에서 진행 중인 취합을 골랐으면 아직 지난 것이 아니다.
  const tail = collection.state === 'active' ? [] : notes;
  return { mark: null, lead: signCountText(collection), notes: [...who, request, ...tail] };
}

export const NO_LEDGER_TEXT = '저장된 엑셀이 없습니다.';

export interface PastLedgerTexts {
  /** 엑셀이 언제의 내용인지 */
  note: string;
}

export const pastLedgerNotes = (kinds: readonly CollectionLedgerKind[], { note }: PastLedgerTexts): readonly string[] =>
  kinds.length === 0 ? [NO_LEDGER_TEXT] : [note];

/** 지난 취합의 팀원 줄: "자산 3건 · 서명 완료 9월 8일 · 팀을 나감" */
export function collectionMemberMeta(
  member: Pick<CollectionMemberDto, 'status' | 'signedAt' | 'left'>,
  collection: Pick<CollectionDto, 'state'>,
  countText: string | null,
): string {
  // 회수하면 받은 서명이 지워진다: 서명하지 않은 것처럼 보이지 않게 요청만 적는다.
  const state = collection.state === 'recalled' ? '요청을 받음' : signStateText(member);
  return [countText, state, member.left ? LEFT_TEXT : null].filter((part) => part !== null).join(' · ');
}

// ---------- 취합 회수 창 ----------

/** keptNote: 회수해도 남는 것 (예: "적어 둔 업무는 그대로 남습니다.") */
export const recallNotes = ({ signed }: Pick<CollectionDto, 'signed'>, keptNote: string): readonly string[] => [
  `${signed > 0 ? '이 취합의 서명은 지워지고, ' : ''}되돌릴 수 없습니다. ${keptNote}`,
];

// ---------- 취합 목록 ----------

const STATE_LABELS: Readonly<Record<CollectionDto['state'], string>> = { active: '진행 중', ended: '끝남', recalled: '회수됨' };

export const stateLabel = ({ state }: Pick<CollectionDto, 'state'>): string => STATE_LABELS[state];
/** "12월 17일 10:00 취합": 하루에 여러 번 요청할 수 있어 시각까지 적는다. */
export const collectionTitle = ({ requestedAt }: Pick<CollectionDto, 'requestedAt'>): string => `${momentLabel(requestedAt)} 취합`;

export interface CollectionListRow {
  title: string;
  meta: string;
  state: string;
}

/** scope: 어느 주·달의 취합인지. 자산은 나누지 않으므로 null */
export function listRow(collection: CollectionDto, scope: string | null): CollectionListRow {
  const base = { title: collectionTitle(collection), state: stateLabel(collection) };
  if (collection.state === 'recalled') return { ...base, meta: scope ?? `${collection.total}명에게 요청` };
  return { ...base, meta: [scope, signCountText(collection)].filter((part) => part !== null).join(' · ') };
}
