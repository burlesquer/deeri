import type { WelfareLedgerStatusDto, WelfareLedgerStatusMemberDto } from '@deeri/shared';
import type { Clock } from '../../lib/clock.js';
import type { UserRecord, UserRepository } from '../auth/userRepository.js';
import { isEnded, memberOf, toCollectionDto, type CollectionView } from '../collections/book.js';
import type { WelfareAccess } from './access.js';
import type { WelfareAccountRecord, WelfareAccountRepository } from './accountRepository.js';
import type { WelfareCaptureRepository } from './captureRepository.js';
import { captureSigning, monthEndOf, usableCapture } from './captureStatus.js';
import type { WelfareCollectionState } from './collectionState.js';
import type { WelfareCollectRepository } from './collectRepository.js';
import { iso } from './presenter.js';

export interface LedgerPeople {
  accountOf: Map<string, WelfareAccountRecord>;
  /**
   * 그 달에 취합할 수 있는 사람: 인증했고 그 달에 전월 잔액이 있던 팀원. 잔액이 없으면 그 줄을 계산할 수 없다.
   * 이미 서명을 요청받은 사람은 잔액을 나중에 기입했어도 그대로 둔다.
   */
  included: UserRecord[];
  /** included 중 엑셀에 찍히는 사람: 그 달의 가장 최근 취합의 대상. 취합이 끝났으면 모두 서명했거나 자동 서명됐다. */
  collected: UserRecord[];
  /** 인증했지만 그 달의 전월 잔액이 없는 사람 */
  excludedNicknames: string[];
}

/** 장부에 들어갈 사람과, 그 달의 서명·캡처 상태 */
export interface WelfareLedgerState {
  people(teamId: string, month: string): LedgerPeople;
  statusOf(teamId: string, month: string): WelfareLedgerStatusDto;
}

interface Deps {
  access: Pick<WelfareAccess, 'balanceReady' | 'balanceReadyFor' | 'statusOf'>;
  users: Pick<UserRepository, 'listByTeam'>;
  accounts: Pick<WelfareAccountRepository, 'listByTeam'>;
  captures: Pick<WelfareCaptureRepository, 'find'>;
  collects: Pick<WelfareCollectRepository, 'state'>;
  state: WelfareCollectionState;
  clock: Clock;
}

export function createWelfareLedgerState(deps: Deps): WelfareLedgerState {
  const { access, users, accounts, captures, collects, state, clock } = deps;

  const peopleOf = (teamId: string, month: string, view: CollectionView | null): LedgerPeople => {
    const accountOf = new Map(accounts.listByTeam(teamId).map((account) => [account.userId, account]));
    const verified = users.listByTeam(teamId).filter((member) => accountOf.has(member.id));
    const isIncluded = ({ id }: UserRecord): boolean =>
      access.balanceReadyFor(id, month) || (memberOf(view, id) !== null && access.balanceReady(id));
    const included = verified.filter(isIncluded);
    return {
      accountOf,
      included,
      collected: included.filter(({ id }) => memberOf(view, id) !== null),
      excludedNicknames: verified.filter((member) => !isIncluded(member)).map((member) => member.nickname),
    };
  };

  const memberDto = (member: UserRecord, month: string, view: CollectionView | null): WelfareLedgerStatusMemberDto => {
    const capture = usableCapture(captures.find(member.id, month), view);
    const signing = capture && captureSigning(capture, view);
    const asked = memberOf(view, member.id);
    const { lastCollectedAt } = collects.state(member.id);
    return {
      userId: member.id,
      nickname: member.nickname,
      name: member.name,
      character: member.character,
      capture: signing?.status ?? 'none',
      hasCapture: capture !== null,
      signStatus: asked?.status ?? null,
      signedAt: signing?.signedAt ?? (asked && asked.signedAt !== null ? iso(asked.signedAt) : null),
      askedAgain: asked?.askedAgain ?? false,
      accountStatus: access.statusOf(member.id),
      lastCollectedAt: lastCollectedAt === null ? null : iso(lastCollectedAt),
      signDeadline: signing?.signDeadline ?? null,
      blocking: asked?.status === 'pending',
    };
  };

  return {
    people: (teamId, month) => peopleOf(teamId, month, state.current(teamId, month)),

    statusOf(teamId, month) {
      const view = state.current(teamId, month);
      const { included, collected, excludedNicknames } = peopleOf(teamId, month, view);
      const monthEnd = monthEndOf(month);
      return {
        month,
        ready: clock() >= monthEnd && collected.length > 0 && isEnded(view),
        collection: view && toCollectionDto(view),
        activeMonth: state.activeMonth(teamId),
        missingDeadline: iso(view ? view.record.deadline : monthEnd),
        members: included.map((member) => memberDto(member, month, view)),
        excludedNicknames,
      };
    },
  };
}
