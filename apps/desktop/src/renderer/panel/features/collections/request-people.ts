import type { CollectionSignStatus } from '@deeri/shared';
import { kstMonthDay } from '../assets/format';
import { namesText } from './collection-text';

/** 서명을 받은 뒤에 내용이 바뀐 사람의 표시 (자산 팀원 줄) */
export const LIST_CHANGED_TEXT = '서명 후 내용 바뀜';

/*
 * 취합을 요청할 사람 고르기. (순수 계산)
 * ongoing: 열려 있는 취합에 더하는 요청이다. 서명한 사람을 고르면 그 서명이 지워지고 다시 서명한다.
 * 아니면 새 취합이다. 고른 사람만 대상이 되고, 지난 취합의 서명은 그대로 남는다.
 */

/** 서명을 받는 사람 한 줄 */
export interface RequestPerson {
  userId: string;
  nickname: string;
  name: string | null;
  /** 가장 최근 취합에서의 상태. 취합이 없거나 대상이 아니었으면 null */
  status: CollectionSignStatus | null;
  signedAt: string | null;
  /** 캡처가 없어 요청할 수 없다 (복후비) */
  noCapture?: boolean;
}

/** 체크를 직접 바꾼 사람만 담는다. 나머지는 지금 상태를 따른다: 창을 열어 둔 사이 서명한 사람은 저절로 빠진다. */
export type Picks = ReadonlyMap<string, boolean>;

const isSigned = ({ status }: RequestPerson): boolean => status === 'signed';
export const isBlocked = ({ noCapture }: RequestPerson): boolean => noCapture === true;
const isAskable = (person: RequestPerson): boolean => !isBlocked(person);

/** 처음에는 새 취합이면 모두, 열려 있는 취합이면 서명하지 않은 사람을 골라 둔다. */
export const isPicked = (person: RequestPerson, picks: Picks, ongoing: boolean): boolean =>
  isAskable(person) && (picks.get(person.userId) ?? (!ongoing || !isSigned(person)));

export const withPick = (picks: Picks, userIds: readonly string[], picked: boolean): Picks =>
  new Map([...picks, ...userIds.map((userId) => [userId, picked] as const)]);

/** 요청할 수 없는 사람을 맨 위로. 나머지 순서는 그대로 */
export const blockedFirst = (people: readonly RequestPerson[]): readonly RequestPerson[] => [
  ...people.filter(isBlocked),
  ...people.filter(isAskable),
];

/** 상태로 거르기 */
export type PeopleFilter = 'all' | 'unsigned' | 'signed' | 'noCapture';

const FILTERS: readonly { id: PeopleFilter; name: string; matches: (person: RequestPerson) => boolean }[] = [
  { id: 'all', name: '전체', matches: () => true },
  { id: 'unsigned', name: '서명 전', matches: (person) => isAskable(person) && !isSigned(person) },
  { id: 'signed', name: '서명함', matches: (person) => isAskable(person) && isSigned(person) },
  { id: 'noCapture', name: '캡처 없음', matches: isBlocked },
];

export const filterPeople = (people: readonly RequestPerson[], filter: PeopleFilter): readonly RequestPerson[] =>
  people.filter(FILTERS.find(({ id }) => id === filter)?.matches ?? isAskable);

/** 보여 줄 칸과 사람 수. 새 취합에는 서명으로 나눌 것이 없고, 캡처 없음은 그런 사람이 있을 때만 있다. 나눌 것이 없으면 빈 목록 */
export function filterOptions(people: readonly RequestPerson[], ongoing: boolean): readonly { id: PeopleFilter; label: string }[] {
  const shown = FILTERS.filter(({ id }) => id === 'all' || (id === 'noCapture' ? people.some(isBlocked) : ongoing));
  return shown.length === 1 ? [] : shown.map(({ id, name, matches }) => ({ id, label: `${name} ${people.filter(matches).length}` }));
}

/** 줄의 오른쪽 글. 새 취합에서는 지난 취합의 상태를 적지 않는다. */
export function personState(person: RequestPerson, ongoing: boolean): string | null {
  if (isBlocked(person)) return '캡처 없음 · 요청 불가';
  if (!ongoing) return null;
  if (!isSigned(person)) return '서명 전';
  return person.signedAt === null ? '서명함' : `${kstMonthDay(person.signedAt)} 서명`;
}

/** "모두 선택 · 6명 중 3명". 캡처 없는 사람이 함께 보이면 그 사람은 빠진다는 것을 이름에 적는다. */
export const pickAllLabel = (shown: readonly RequestPerson[], count: number): string =>
  `${shown.some(isBlocked) ? '캡처 있는 사람' : '모두 선택'} · ${shown.filter(isAskable).length}명 중 ${count}명`;

/** 이미 서명했는데 다시 요청하면 서명이 지워진다는 안내. 해당하는 사람이 없으면 null */
function eraseNote(picked: readonly RequestPerson[], ongoing: boolean): string | null {
  const again = ongoing ? picked.filter(isSigned).length : 0;
  return again > 0 ? `이미 서명한 ${again}명은 앞 서명이 지워지고 다시 서명해야 합니다.` : null;
}

function restNote(restCount: number, ongoing: boolean): string | null {
  if (restCount === 0) return null;
  return ongoing ? '고르지 않은 사람은 지금 상태 그대로입니다.' : `고르지 않은 ${restCount}명은 이번 취합에 들어가지 않습니다.`;
}

/** 목록과 기한 아래의 안내 */
export function requestNotes(people: readonly RequestPerson[], picks: Picks, ongoing: boolean): readonly string[] {
  const askable = people.filter(isAskable);
  if (askable.length === 0) return ['지금 요청할 수 있는 사람이 없습니다.'];
  const picked = askable.filter((person) => isPicked(person, picks, ongoing));
  if (picked.length === 0) return ['서명을 요청할 사람을 골라 주세요.'];
  const effect = eraseNote(picked, ongoing) ?? restNote(askable.length - picked.length, ongoing);
  return [...(effect === null ? [] : [effect]), '슬랙 DM으로 알리고, 기한이 지나면 자동 서명됩니다.'];
}

/** 모두 골랐는데 캡처 없는 사람이 있을 때, 보내기 전에 한 번 더 알리는 것 */
export interface SkipNotice {
  lead: string;
  names: string;
  /** 이미 서명한 사람이 있으면 서명이 지워진다는 안내 */
  eraseNote: string | null;
  question: string;
}

export function skipNotice(people: readonly RequestPerson[], picks: Picks, ongoing: boolean): SkipNotice | null {
  const blocked = people.filter(isBlocked);
  const askable = people.filter(isAskable);
  const isEveryone = askable.length > 0 && askable.every((person) => isPicked(person, picks, ongoing));
  if (blocked.length === 0 || !isEveryone) return null;
  return {
    lead: `캡처 없는 ${blocked.length}명에게는 보내지 않습니다`,
    names: namesText(blocked.map(({ nickname }) => nickname)),
    eraseNote: eraseNote(askable, ongoing),
    question: `${askable.length}명에게만 요청할까요?`,
  };
}

/** 보낼 사람. resign: 그 가운데 서명한 줄 알고 고른 사람. 창을 연 사이 막 서명한 사람의 서명은 서버가 지우지 않는다. */
export function requestTargets(
  people: readonly RequestPerson[],
  picks: Picks,
  ongoing: boolean,
): { userIds: readonly string[]; resign: readonly string[] } {
  const picked = people.filter((person) => isPicked(person, picks, ongoing));
  const idsOf = (list: readonly RequestPerson[]): readonly string[] => list.map(({ userId }) => userId);
  return { userIds: idsOf(picked), resign: ongoing ? idsOf(picked.filter(isSigned)) : [] };
}

export const requestLabel = (count: number): string => (count > 0 ? `${count}명에게 요청` : '요청');
/** 보낸 뒤 카드에 보여 줄 한 줄 */
export const requestedText = (count: number): string => `${count}명에게 취합을 요청했습니다.`;
