import type {
  WelfareAdminMembersDto,
  WelfareCreditDto,
  WelfareLedgerDto,
  WelfareLedgerStatusDto,
  WelfareCollectStatusDto,
  WelfareVerifyFailure,
} from '@deeri/shared';
import type { Clock } from '../../lib/clock.js';
import { AppError } from '../../lib/errors.js';
import type { UserRecord, UserRepository } from '../auth/userRepository.js';
import { memberOf, toCollectionDto } from '../collections/book.js';
import type { WelfareAccess } from './access.js';
import type { WelfareAccountRepository } from './accountRepository.js';
import { prevBalanceOf } from './balance.js';
import type { BalanceReader } from './balanceReader.js';
import type { WelfareCaptureRepository } from './captureRepository.js';
import { captureSigning, usableCapture } from './captureStatus.js';
import type { WelfareCollectionState } from './collectionState.js';
import type { WelfareCollectRepository } from './collectRepository.js';
import { addMonths, assertMonthAllowed, currentMonth } from './dates.js';
import { toWelfareLedgerDto, type ReadWelfareLedger } from './ledgerContent.js';
import type { WelfareLedgerState } from './ledgerState.js';
import { iso } from './presenter.js';
import type { WelfareSettingsRepository } from './settingsRepository.js';
import type { WelfareTransactionRepository } from './transactionRepository.js';

/** 복후비 관리자만 쓰는 기능 */
export interface WelfareAdminService {
  members(manager: UserRecord): WelfareAdminMembersDto;
  /** 그 팀원의 "이번 달의 전월 잔액"을 기입한다. 다시 기입하면 기준이 이번 달로 옮겨진다. */
  setPrevBalance(manager: UserRecord, targetUserId: string, amount: number): WelfareAdminMembersDto;
  /** 인증한 팀원 모두의 전월 잔액을 0원으로 맞춘다. 이미 기입한 값도 덮어쓴다. */
  zeroPrevBalances(manager: UserRecord): WelfareAdminMembersDto;
  credit(manager: UserRecord): WelfareCreditDto;
  /** 이번 달부터 적용된다. 지난 달들의 계산은 바뀌지 않는다. */
  setCredit(manager: UserRecord, monthlyCredit: number): WelfareCreditDto;
  /** 팀원별 수집 상태: 계정 상태, 마지막 수집, 마지막 실패, 지난달 캡처 */
  collectStatus(manager: UserRecord): WelfareCollectStatusDto;
  /** 장부를 내려받을 수 있는지와, 장부에 들어갈 사람들의 그 달 서명·캡처 상태 */
  ledgerStatus(manager: UserRecord, month: string): WelfareLedgerStatusDto;
  /** 그 달의 취합이 끝났고 들어갈 사람이 있어야 한다(ledgerStatus의 ready). 아니면 WELFARE_LEDGER_NOT_READY. */
  ledger(manager: UserRecord, month: string): Promise<WelfareLedgerDto>;
}

interface Deps {
  access: WelfareAccess;
  users: UserRepository;
  accounts: WelfareAccountRepository;
  settings: WelfareSettingsRepository;
  transactions: Pick<WelfareTransactionRepository, 'acknowledgeAll'>;
  balances: BalanceReader;
  captures: Pick<WelfareCaptureRepository, 'find'>;
  state: WelfareCollectionState;
  ledgerState: WelfareLedgerState;
  collects: Pick<WelfareCollectRepository, 'state'>;
  readLedger: ReadWelfareLedger;
  clock: Clock;
}

const FAILURE_REASONS: readonly WelfareVerifyFailure[] = [
  'LOGIN_FAILED',
  'CARD_NOT_FOUND',
  'SITE_ERROR',
  'BROWSER_NOT_FOUND',
];
const failureReasonOf = (stored: string): WelfareVerifyFailure | null =>
  FAILURE_REASONS.find((reason) => reason === stored) ?? null;

export function createWelfareAdminService(deps: Deps): WelfareAdminService {
  const { access, users, accounts, settings, transactions, balances } = deps;
  const { captures, state: collectionState, ledgerState, collects, readLedger, clock } = deps;

  const membersOf = (teamId: string): WelfareAdminMembersDto => {
    const month = currentMonth(clock());
    const verifiedAt = new Map(
      accounts.listByTeam(teamId).map((account) => [account.userId, account.verifiedAt]),
    );
    return {
      members: users.listByTeam(teamId).map((member) => {
        const at = verifiedAt.get(member.id);
        const sources = balances.sourcesFor(member.id, teamId);
        return {
          userId: member.id,
          nickname: member.nickname,
          slackId: member.slackId,
          character: member.character,
          verified: at !== undefined,
          verifiedAt: at === undefined ? null : iso(at),
          // 기입한 달이 지났으면 그동안의 크레딧·사용금액을 반영해 굴려 온 "이번 달의 전월 잔액"이다.
          prevBalance: sources.anchors.length > 0 ? prevBalanceOf(month, sources) : null,
        };
      }),
    };
  };

  const writePrevBalance = (manager: UserRecord, teamId: string, userId: string, amount: number): void => {
    // 처음 기입하는 순간 사용내역이 열린다. 그동안 쌓인 내역이 한꺼번에 "신규"로 보이지 않게 한다.
    if (settings.balanceSince(userId) === null) transactions.acknowledgeAll(userId, clock());
    settings.savePrevBalance({ userId, teamId, month: currentMonth(clock()), amount, setBy: manager.id, setAt: clock() });
  };

  return {
    members(manager) {
      return membersOf(access.manager(manager).membership.teamId);
    },

    setPrevBalance(manager, targetUserId, amount) {
      const { teamId } = access.manager(manager).membership;
      const target = users.findById(targetUserId);
      if (!target || target.membership?.teamId !== teamId) {
        throw new AppError('NOT_FOUND', '같은 팀의 멤버가 아닙니다.');
      }
      if (!accounts.find(target.id)) {
        throw new AppError('WELFARE_NOT_VERIFIED', '우리카드 계정을 인증한 팀원에게만 기입할 수 있습니다.');
      }
      writePrevBalance(manager, teamId, target.id, amount);
      return membersOf(teamId);
    },

    zeroPrevBalances(manager) {
      const { teamId } = access.manager(manager).membership;
      // 인증하지 않은 팀원은 잔액을 가질 수 없다: 건너뛴다.
      for (const account of accounts.listByTeam(teamId)) writePrevBalance(manager, teamId, account.userId, 0);
      return membersOf(teamId);
    },

    credit(manager) {
      const { teamId } = access.manager(manager).membership;
      return { monthlyCredit: balances.creditOf(teamId, currentMonth(clock())) };
    },

    setCredit(manager, monthlyCredit) {
      const { teamId } = access.manager(manager).membership;
      settings.saveCredit(teamId, currentMonth(clock()), monthlyCredit);
      return { monthlyCredit };
    },

    collectStatus(manager) {
      const { teamId } = access.manager(manager).membership;
      const captureMonth = addMonths(currentMonth(clock()), -1);
      const view = collectionState.current(teamId, captureMonth);
      return {
        captureMonth,
        collection: view && toCollectionDto(view),
        members: users.listByTeam(teamId).map((member) => {
          const state = collects.state(member.id);
          const capture = usableCapture(captures.find(member.id, captureMonth), view);
          const reason = state.lastError ? failureReasonOf(state.lastError.reason) : null;
          return {
            userId: member.id,
            nickname: member.nickname,
            character: member.character,
            accountStatus: access.statusOf(member.id),
            lastCollectedAt: state.lastCollectedAt === null ? null : iso(state.lastCollectedAt),
            lastError: state.lastError && reason ? { reason, at: iso(state.lastError.at) } : null,
            lastMonthCapture: capture ? captureSigning(capture, view).status : 'none',
            signStatus: memberOf(view, member.id)?.status ?? null,
          };
        }),
        checkedAt: iso(clock()),
      };
    },

    ledgerStatus(manager, month) {
      const { teamId } = access.manager(manager).membership;
      assertMonthAllowed(clock(), month);
      return ledgerState.statusOf(teamId, month);
    },

    async ledger(manager, month) {
      const { teamId } = access.manager(manager).membership;
      assertMonthAllowed(clock(), month);
      if (!ledgerState.statusOf(teamId, month).ready) throw new AppError('WELFARE_LEDGER_NOT_READY');
      const content = readLedger(teamId, month);
      if (!content) throw new AppError('NOT_IN_TEAM');
      return toWelfareLedgerDto(content);
    },
  };
}
