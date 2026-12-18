import { welfareBlockedWhy, WHY } from '../../why';
import type { CollectionDto, CollectionSignStatus, WelfareLedgerStatusDto, WelfareLedgerStatusMemberDto } from '@deeri/shared';
import { collectionCard, isLapsed, lapsedStateText, namesText, signCountText, signedText, signMark, signStateText, type CollectCard, type SignMark } from '../collections/collection-text';
import type { RequestPerson } from '../collections/request-people';
import { excludedNamesText } from './labels';

/** 취합 화면(복후비 관리자)의 문구: 취합 카드와 팀원 줄. (순수 계산) */

/** 한 쪽에 보이는 팀원 수 (화면이 스크롤되지 않도록 정한 값) */
export const LEDGER_MEMBERS_PAGE_SIZE = 5;
/** 취합이 진행 중인 동안 다시 묻는 간격: 누가 서명했는지 따라간다. */
export const LEDGER_STATUS_REFRESH_MS = 30_000;
/** 카드의 한 줄에 이름을 몇 명까지 적을지 (서명 전·요청 전·캡처 없음을 한 줄에 함께 적는다) */
const CARD_NAMES_SHOWN = 3;

type Member = WelfareLedgerStatusMemberDto;

const monthIndex = (month: string): number => Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7));

/** 두 화살표 사이의 글: 이번 달 / 지난달 / 3달 전 */
export function monthPosition(month: string, currentMonth: string): string {
  const ago = monthIndex(currentMonth) - monthIndex(month);
  if (ago <= 0) return '이번 달';
  return ago === 1 ? '지난달' : `${ago}달 전`;
}

// ---------- 팀원 줄 ----------

const isSigned = ({ capture, signStatus }: Pick<Member, 'capture' | 'signStatus'>): boolean =>
  signStatus === 'signed' || capture === 'signed';

/** before: 취합을 요청하기 전 / asked: 요청했다 / lapsed: 새로 취합할 차례 */
export type LedgerPhase = 'before' | 'asked' | 'lapsed';

export function ledgerPhase({ collection }: Pick<WelfareLedgerStatusDto, 'collection'>): LedgerPhase {
  if (collection === null) return 'before';
  return isLapsed(collection) ? 'lapsed' : 'asked';
}

/** 관리자가 열어 볼 캡처가 있는지: 서명했거나 자동 서명된 사람 */
export const hasCollectedCapture = (status: CollectionSignStatus | null): boolean => status === 'signed' || status === 'deemed';

/** 팀원 한 사람의 상태. 캡처가 없으면 서명보다 그것을 먼저 알린다. 새로 취합할 차례에는 서명보다 캡처가 있는지를 알린다. */
export function ledgerMemberMeta(member: Member, phase: LedgerPhase): string {
  if (phase === 'lapsed') {
    const signed = lapsedStateText({ status: member.signStatus, signedAt: member.signedAt });
    const capture = member.hasCapture ? '캡처 있음' : '캡처 없음';
    return signed === null ? capture : `${capture} · ${signed}`;
  }
  if (isSigned(member)) return signedText(member.signedAt);
  if (!member.hasCapture) return '캡처 없음';
  if (member.signStatus === null) return phase === 'asked' ? '캡처 있음 · 요청 전' : '캡처 있음';
  return signStateText({ status: member.signStatus, signedAt: member.signedAt, askedAgain: member.askedAgain });
}

export function ledgerMemberMark(member: Member, phase: LedgerPhase): SignMark | null {
  if (phase === 'lapsed') return member.hasCapture ? null : 'alert';
  if (isSigned(member)) return 'ok';
  return member.hasCapture ? signMark(member.signStatus) : 'alert';
}

// ---------- 취합 카드 ----------

const namesOf = (members: readonly Member[]): string =>
  namesText(
    members.map(({ nickname }) => nickname),
    CARD_NAMES_SHOWN,
  );

type MonthState = Pick<WelfareLedgerStatusDto, 'month' | 'collection' | 'activeMonth'>;

/** 이 달에 새 취합을 시작하지 못하게 막는 다른 달. 이 달의 취합이 열려 있으면 거기에 더할 수 있으므로 null */
export const blockingMonth = ({ month, collection, activeMonth }: MonthState): string | null =>
  activeMonth === null || activeMonth === month || collection?.open ? null : activeMonth;

/** 처음 보여 줄 달: 취합이 진행 중인 달, 없으면 지난달 */
export const startMonth = (collections: readonly CollectionDto[], lastMonth: string): string =>
  collections
    .filter(({ state }) => state === 'active')
    .map(({ scope }) => scope)
    .sort()
    .at(-1) ?? lastMonth;

/** 취합을 요청할 수 있는 달인지: 끝난 달이고 장부에 들어갈 사람이 있고, 다른 달의 취합이 진행 중이 아니다. */
export const canRequestMonth = (status: MonthState & Pick<WelfareLedgerStatusDto, 'members'>, currentMonth: string): boolean =>
  status.month < currentMonth && status.members.length > 0 && blockingMonth(status) === null;

const monthName = (month: string): string => `${Number(month.slice(5))}월`;

/** 꺼진 「취합 요청」을 눌렀을 때 캐릭터가 하는 말. 장부에 들어갈 사람이 없을 때는 카드가 이미 말하므로 없다. */
export function requestWhy(status: MonthState, currentMonth: string): string | undefined {
  if (status.month >= currentMonth) return WHY.welfareThisMonth;
  const blocking = blockingMonth(status);
  return blocking === null ? undefined : welfareBlockedWhy(Number(blocking.slice(5)));
}

/** 다른 달의 취합이 진행 중일 때의 카드 */
function blockedCard(blocking: string, collection: CollectionDto | null): CollectCard {
  return {
    mark: null,
    lead: `${monthName(blocking)} 취합이 진행 중입니다`,
    notes: collection === null ? [] : [`최근 취합: ${signCountText(collection)}`],
  };
}

/** 캡처는 지난달 것만 새로 받는다(서버의 backfill.captureMonth). 더 앞선 달은 기다려도 생기지 않는다. */
const canStillCapture = (month: string, currentMonth: string): boolean => monthIndex(currentMonth) - monthIndex(month) === 1;
const TOO_OLD_NOTE = '캡처는 지난달 것만 새로 만들 수 있어, 이 달의 캡처는 더 생기지 않습니다.';

/** 캡처 없는 사람을 빼고 요청할 때, 그 사람은 어떻게 되는지 */
export const noCaptureNote = (month: string, currentMonth: string): string =>
  canStillCapture(month, currentMonth) ? '캡처가 만들어지면 기한 안에 같은 취합에 더해 요청할 수 있습니다.' : TOO_OLD_NOTE;

function beforeCard(members: readonly Member[], isCapturable: boolean): CollectCard {
  const missing = members.filter(({ hasCapture }) => !hasCapture);
  return {
    mark: null,
    lead: `취합 요청 전 · ${members.length}명 중 ${members.length - missing.length}명 캡처 있음`,
    notes:
      missing.length === 0
        ? ['모두 캡처가 있습니다.']
        : [`캡처가 없는 사람: ${namesOf(missing)}`, `캡처가 있는 사람만 요청할 수 있습니다. ${isCapturable ? '캡처는 각자 PC에서 Deeri를 켜 두면 만들어집니다.' : TOO_OLD_NOTE}`],
  };
}

/** 요청 창에서 고를 사람들. 캡처가 없으면 서명할 것이 없어 고를 수 없다. */
export const requestPeople = (members: readonly Member[]): readonly RequestPerson[] =>
  members.map((member) => ({
    userId: member.userId,
    nickname: member.nickname,
    name: member.name,
    status: member.signStatus,
    signedAt: member.signedAt,
    noCapture: !member.hasCapture,
  }));

/** 그 달의 취합 카드 */
export function ledgerCard(status: WelfareLedgerStatusDto, currentMonth: string, now: number): CollectCard {
  const { month, collection, members } = status;
  if (month >= currentMonth) return { mark: null, lead: '취합 요청 전', notes: ['이번 달은 다음 달부터 취합할 수 있습니다.'] };
  const blocking = blockingMonth(status);
  if (blocking !== null) return blockedCard(blocking, collection);
  if (!collection) {
    return members.length > 0 ? beforeCard(members, canStillCapture(month, currentMonth)) : { mark: null, lead: '장부에 들어갈 팀원이 없습니다', notes: [] };
  }
  const unsigned = members.filter(({ signStatus }) => signStatus === 'pending' || signStatus === 'deemed');
  const ready = unsigned.filter(({ hasCapture }) => hasCapture);
  const unasked = members.filter((member) => member.signStatus === null && member.hasCapture && !isSigned(member));
  const missing = members.filter((member) => !member.hasCapture && !isSigned(member));
  // 요청한 뒤 팀을 나가거나 인증을 풀면 이 목록에 없다.
  const gone = collection.total - collection.signed - unsigned.length;
  const who = [
    ready.length > 0 ? `서명 전: ${namesOf(ready)}` : null,
    unasked.length > 0 ? `요청 전: ${namesOf(unasked)}` : null,
    missing.length > 0 ? `캡처 없음: ${namesOf(missing)}` : null,
    gone > 0 ? `장부에서 빠진 ${gone}명` : null,
  ]
    .filter((part) => part !== null)
    .join(' · ');
  return collectionCard(collection, { who, signedNote: null, now });
}

/** "그달 전월 잔액이 없어 제외: 홍길동, 김철수". 빠진 사람이 없으면 null */
export const ledgerExcludedText = (nicknames: readonly string[]): string | null =>
  nicknames.length > 0 ? `그달 전월 잔액이 없어 제외: ${excludedNamesText(nicknames)}` : null;
