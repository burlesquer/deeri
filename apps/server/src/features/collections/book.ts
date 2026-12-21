import { randomUUID } from 'node:crypto';
import { COLLECTION_LIMITS, type CollectionDto, type CollectionSignStatus, type CollectionState } from '@deeri/shared';
import type { Clock } from '../../lib/clock.js';
import { AppError } from '../../lib/errors.js';
import type { CollectionRecord, CollectionRepository, MemberRecord } from './repository.js';

const DAY_MS = 24 * 60 * 60 * 1000;

export interface CollectionMember extends MemberRecord {
  status: CollectionSignStatus;
  /** 다시 서명해 달라는 요청을 받고 아직 서명하지 않았다 */
  askedAgain: boolean;
}

/** 지금 시각으로 읽은 취합. 상태는 저장하지 않으므로 읽을 때마다 여기서 정해진다. */
export interface CollectionView {
  record: CollectionRecord;
  state: CollectionState;
  /** 열려 있다: 기한 전이고 회수하지 않았다. 모두 서명했어도 참이다. */
  open: boolean;
  members: CollectionMember[];
  total: number;
  signed: number;
}

export interface CollectionInput {
  teamId: string;
  scope: string;
  /** 생략하면 열려 있는 취합은 그 기한 그대로, 새 취합은 defaultDeadline */
  deadline?: number | undefined;
  defaultDeadline: number;
  /** 지금 서명을 요청할 수 있는 사람 모두 */
  userIds: readonly string[];
  /** 그 가운데 요청할 사람. 생략하면 모두 */
  chosen?: readonly string[] | undefined;
  /** 관리자가 화면에서 보고 있던 열려 있는 취합. 없으면 null */
  replaces: string | null;
  /** 서명을 지우고 다시 받을 사람. 고른 사람 가운데 여기 없는 사람의 서명은 그대로 둔다. 생략하면 고른 사람 모두 */
  resign?: readonly string[] | undefined;
}

export interface RequestedCollection extends CollectionView {
  /** 열려 있던 취합의 기한이 이 요청으로 바뀌었다 */
  deadlineMoved: boolean;
}

/** 취합 규칙(계약은 @deeri/shared의 collection.ts). 쓰는 함수는 호출한 쪽 트랜잭션 안에서 부른다. */
export interface CollectionBook {
  /** 그 범위에서 회수되지 않은 가장 최근 취합 */
  current(teamId: string, scope: string): CollectionView | null;
  /** 없거나 다른 팀·기능의 것이면 COLLECTION_NOT_FOUND */
  get(teamId: string, id: string): CollectionView;
  list(teamId: string, scope?: string): CollectionView[];
  /** 지금 서명을 받는 취합만. 진행 중인 취합이나 서명을 기다리는 취합을 찾을 때는 이것을 쓴다(지난 취합을 모두 읽지 않는다). */
  listOpen(teamId: string): CollectionView[];
  /** 열려 있는 취합이 있으면 거기에 더하고, 없으면 새로 시작한다. 요청할 수 없는 사람을 골랐으면 VALIDATION */
  request(input: CollectionInput): RequestedCollection;
  /** 열려 있는 취합만. 아니면 COLLECTION_CLOSED */
  changeDeadline(teamId: string, id: string, deadline: number): CollectionView;
  /** 회수하기 직전의 모습을 돌려준다(누구에게 알릴지, 몇 명이 서명했는지). */
  recall(teamId: string, id: string): CollectionView;
  /** 서명하지 않고 떠난 사람은 기한이 남은 취합에서 빠진다. 서명은 남는다. */
  memberLeft(teamId: string, userId: string): void;
  /** 서명한 것이 없어졌다: 기한이 남은 취합에서 그 사람의 서명을 푼다. */
  signatureVoided(teamId: string, userId: string): void;
  removeTeam(teamId: string): void;
}

export const isActive = (view: CollectionView | null): view is CollectionView => view?.state === 'active';

/** 취합이 끝났다(모두 서명했거나 기한이 지났다). 이때부터 엑셀을 받을 수 있다. */
export const isEnded = (view: CollectionView | null): boolean => view?.state === 'ended';

export const memberOf = (view: CollectionView | null, userId: string): CollectionMember | null =>
  view?.members.find((member) => member.userId === userId) ?? null;

export function toCollectionDto({ record, state, open, total, signed }: CollectionView): CollectionDto {
  return {
    id: record.id,
    scope: record.scope,
    requestedAt: new Date(record.requestedAt).toISOString(),
    deadline: new Date(record.deadline).toISOString(),
    state,
    open,
    total,
    signed,
  };
}

/** 지금 서명을 받을 수 있는지. 모두 서명했어도 기한 전이면 풀린 서명을 다시 받는다. */
const isAccepting = (record: CollectionRecord, now: number): boolean =>
  record.recalledAt === null && now < record.deadline;

function viewOf(record: CollectionRecord, rows: readonly MemberRecord[], now: number): CollectionView {
  const open = isAccepting(record, now);
  const unsigned: CollectionSignStatus = open ? 'pending' : 'deemed';
  const members = rows.map((row) => {
    const status = row.signedAt === null ? unsigned : ('signed' as const);
    return { ...row, status, askedAgain: status === 'pending' && row.askedAgainAt !== null };
  });
  const ongoing: CollectionState = members.some(({ status }) => status === 'pending') ? 'active' : 'ended';
  return {
    record,
    state: record.recalledAt === null ? ongoing : 'recalled',
    open,
    members,
    total: members.length,
    signed: members.filter(({ status }) => status === 'signed').length,
  };
}

function assertDeadline(deadline: number, now: number): void {
  if (deadline <= now) throw new AppError('VALIDATION', '서명 기한은 지금보다 뒤여야 합니다.');
  if (deadline > now + COLLECTION_LIMITS.deadlineDaysMax * DAY_MS) {
    throw new AppError('VALIDATION', `서명 기한은 ${COLLECTION_LIMITS.deadlineDaysMax}일 안이어야 합니다.`);
  }
}

/** 그 취합에서 그 사람이 서명할 것이 있는지 (복후비: 캡처) */
export type HasSignable = (record: CollectionRecord, userId: string) => boolean;

export function createCollectionBook(
  collections: CollectionRepository,
  clock: Clock,
  hasSignable: HasSignable = () => true,
): CollectionBook {
  const view = (record: CollectionRecord): CollectionView => {
    const now = clock();
    const rows = collections.members(record);
    if (record.recalledAt !== null || now < record.deadline) return viewOf(record, rows, now);
    // 요청한 뒤에 서명할 것이 없어진 사람은 자동 서명으로 치지 않는다: 대상이 아니었던 것과 같다.
    return viewOf(record, rows.filter(({ userId, signedAt }) => signedAt !== null || hasSignable(record, userId)), now);
  };

  const current = (teamId: string, scope: string): CollectionView | null => {
    const record = collections.latest(teamId, scope);
    return record ? view(record) : null;
  };

  const get = (teamId: string, id: string): CollectionView => {
    const record = collections.find(teamId, id);
    if (!record) throw new AppError('COLLECTION_NOT_FOUND');
    return view(record);
  };

  /** 열려 있는 취합에서 그 사람의 줄 */
  const openRowsOf = (teamId: string, userId: string): { record: CollectionRecord; row: MemberRecord }[] => {
    const now = clock();
    return collections
      .listOpen(teamId, now)
      .flatMap((record) => {
        const row = collections.members(record).find((member) => member.userId === userId);
        return row ? [{ record, row }] : [];
      });
  };

  const chosenOf = ({ userIds, chosen = userIds }: CollectionInput): readonly string[] => {
    if (userIds.length === 0) throw new AppError('VALIDATION', '서명을 받을 사람이 없습니다.');
    if (chosen.length === 0) throw new AppError('VALIDATION', '서명을 요청할 사람을 골라 주세요.');
    const askable = new Set(userIds);
    if (chosen.some((userId) => !askable.has(userId))) {
      throw new AppError('VALIDATION', '지금 서명을 요청할 수 없는 사람이 있습니다. 화면을 새로 확인해 주세요.');
    }
    return [...new Set(chosen)];
  };

  /** 그사이 취합이 시작됐거나(두 번 눌린 요청도) 기한이 지났으면, 관리자가 본 것과 다른 취합에 요청하지 않는다. */
  const assertSeen = (ongoing: CollectionView | null, seen: string | null): void => {
    if (ongoing ? ongoing.record.id === seen : seen === null) return;
    throw new AppError(ongoing ? 'COLLECTION_ACTIVE' : 'COLLECTION_CLOSED');
  };

  /** 열려 있는 취합에 더한다: 서명한 사람은 다시, 대상이 아니던 사람은 새로 서명한다. */
  const addTo = (ongoing: CollectionView, chosen: readonly string[], deadline: number, resign = chosen): void => {
    const { record } = ongoing;
    const erasable = new Set(resign);
    if (deadline !== record.deadline) collections.setDeadline(record, deadline);
    for (const userId of chosen) {
      const member = memberOf(ongoing, userId);
      if (member === null) collections.addMember(record, userId);
      else if (member.status === 'signed' && erasable.has(userId)) collections.askAgain(record, userId, clock());
    }
  };

  return {
    current,
    get,
    list: (teamId, scope) => collections.list(teamId, scope).map(view),
    // 읽는 사이에 기한이 지난 것은 view가 닫힌 것으로 본다.
    listOpen: (teamId) => collections.listOpen(teamId, clock()).map(view).filter(({ open }) => open),

    request(input) {
      const { teamId, scope } = input;
      const now = clock();
      const chosen = chosenOf(input);
      const latest = current(teamId, scope);
      const ongoing = latest?.open ? latest : null;
      assertSeen(ongoing, input.replaces);
      const deadline = input.deadline ?? ongoing?.record.deadline ?? input.defaultDeadline;
      assertDeadline(deadline, now);
      if (ongoing) {
        addTo(ongoing, chosen, deadline, input.resign);
        return { ...get(teamId, ongoing.record.id), deadlineMoved: deadline !== ongoing.record.deadline };
      }
      const record = { id: randomUUID(), teamId, scope, requestedAt: now, deadline, recalledAt: null };
      collections.insert(record, chosen);
      return { ...view(record), deadlineMoved: false };
    },

    changeDeadline(teamId, id, deadline) {
      const { record, open } = get(teamId, id);
      if (!open) throw new AppError('COLLECTION_CLOSED');
      assertDeadline(deadline, clock());
      collections.setDeadline(record, deadline);
      return get(teamId, id);
    },

    recall(teamId, id) {
      const recalled = get(teamId, id);
      if (!isActive(recalled)) throw new AppError('COLLECTION_CLOSED');
      collections.recall(recalled.record, clock());
      return recalled;
    },

    removeTeam: (teamId) => collections.deleteTeam(teamId),

    memberLeft(teamId, userId) {
      for (const { record, row } of openRowsOf(teamId, userId)) {
        if (row.signedAt === null) collections.removeMember(record, userId);
      }
    },

    signatureVoided(teamId, userId) {
      for (const { record } of openRowsOf(teamId, userId)) collections.unsign(record, userId);
    },
  };
}
