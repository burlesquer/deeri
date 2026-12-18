import type {
  WelfareAlarmsDto,
  WelfareCalendarDayDto,
  WelfareCalendarDto,
  WelfareCaptureDto,
  WelfareCaptureImageDto,
  WelfareOverviewDto,
  WelfareSignRequest,
  WelfareSummaryDto,
  WelfareTransactionsDto,
  WelfareTransactionsQuery,
} from '@deeri/shared';
import type { Clock } from '../../lib/clock.js';
import { AppError } from '../../lib/errors.js';
import type { UserRecord, UserRepository } from '../auth/userRepository.js';
import { memberOf, type CollectionView } from '../collections/book.js';
import type { CollectionRepository } from '../collections/repository.js';
import type { TeamRepository } from '../teams/repository.js';
import type { WelfareAccess } from './access.js';
import type { WelfareAccountRepository } from './accountRepository.js';
import type { WelfareCollectRepository } from './collectRepository.js';
import { summaryOf } from './balance.js';
import type { BalanceReader } from './balanceReader.js';
import type { CaptureRecord, WelfareCaptureRepository } from './captureRepository.js';
import { captureSigning, usableCapture } from './captureStatus.js';
import type { CaptureStore } from './captureStore.js';
import type { WelfareCollectionState } from './collectionState.js';
import {
  assertMonthAllowed,
  firstDay,
  lastDay,
  monthPaging,
  resolveRange,
  startOfDay,
  today,
} from './dates.js';
import { iso, toMyCollectionDto, toTransactionDto, totalOf } from './presenter.js';
import type { WelfareSettingsRepository } from './settingsRepository.js';
import type { WelfareTransactionRepository } from './transactionRepository.js';

/** 팀원이 자기 복리후생비를 보는 기능. overview 말고는 인증(잠기지 않음)과 전월 잔액 기입이 끝나야 쓸 수 있다. */
export interface WelfareService {
  overview(user: UserRecord): WelfareOverviewDto;
  transactions(user: UserRecord, query: WelfareTransactionsQuery): WelfareTransactionsDto;
  acknowledge(user: UserRecord): void;
  summary(user: UserRecord): WelfareSummaryDto;
  calendar(user: UserRecord, month: string): WelfareCalendarDto;
  capture(user: UserRecord, month: string): WelfareCaptureDto;
  captureImage(user: UserRecord, month: string): WelfareCaptureImageDto;
  /** 그 달의 진행 중인 취합에 서명을 남긴다. 캡처 그림은 그대로 둔다. */
  sign(user: UserRecord, month: string, input: WelfareSignRequest): WelfareCaptureDto;
  alarms(user: UserRecord): WelfareAlarmsDto;
  updateAlarms(user: UserRecord, alarms: WelfareAlarmsDto): WelfareAlarmsDto;
}

interface Deps {
  access: WelfareAccess;
  users: Pick<UserRepository, 'findById'>;
  teams: Pick<TeamRepository, 'findById'>;
  accounts: WelfareAccountRepository;
  transactions: WelfareTransactionRepository;
  captures: Pick<WelfareCaptureRepository, 'find'>;
  collections: Pick<CollectionRepository, 'sign' | 'signature'>;
  state: WelfareCollectionState;
  settings: WelfareSettingsRepository;
  store: Pick<CaptureStore, 'read'>;
  balances: BalanceReader;
  collects: Pick<WelfareCollectRepository, 'state'>;
  clock: Clock;
}

const NOT_REQUESTED_MESSAGE = '복후비 관리자가 취합을 요청하면 서명할 수 있습니다.';

export function createWelfareService(deps: Deps): WelfareService {
  const { access, users, teams, accounts, transactions, captures, collections, state } = deps;
  const { settings, store, balances, collects, clock } = deps;

  const managerNicknameOf = (teamId: string): string => {
    const team = teams.findById(teamId);
    return (team && users.findById(team.welfareManagerUserId)?.nickname) ?? '';
  };

  const captureDto = (userId: string, teamId: string, month: string): WelfareCaptureDto => {
    const view = state.current(teamId, month);
    const record = usableCapture(captures.find(userId, month), view);
    return {
      month,
      capture: record && { createdAt: iso(record.createdAt), ...captureSigning(record, view) },
      collection: toMyCollectionDto(view, userId),
      managerNickname: managerNicknameOf(teamId),
      ...monthPaging(clock(), month),
    };
  };

  const existingCapture = (userId: string, month: string, view: CollectionView | null): { record: CaptureRecord; png: Buffer } => {
    const record = usableCapture(captures.find(userId, month), view);
    const png = record ? store.read(record.filePath) : null;
    if (!record || !png) throw new AppError('WELFARE_CAPTURE_NOT_FOUND');
    return { record, png };
  };

  return {
    overview(user) {
      const { teamId, welfareManager } = access.member(user);
      const accountStatus = access.statusOf(user.id);
      const hasAccount = accounts.find(user.id) !== null;
      const balanceReady = access.balanceReady(user.id);
      // 사용내역이 잠겨 있는 동안에는 그 안의 느낌표도 띄우지 않는다.
      const unlocked = access.reachable(user.id);
      const captureMonth = unlocked ? state.awaitedMonth(teamId, user.id) : null;
      return {
        accountStatus,
        isManager: welfareManager,
        balanceReady,
        badges: {
          // 인증한 적이 없거나, 로그인 실패가 쌓여 재인증이 필요하다.
          account: !hasAccount || accountStatus === 'blocked',
          // 오늘(KST) 처음 수집된 미확인 내역만 신규다. 날짜가 바뀌면 신규에서 빠진다.
          transactions: unlocked && transactions.hasUnacknowledged(user.id, startOfDay(clock())),
          capture: captureMonth !== null,
          members: welfareManager && !access.teamBalancesReady(teamId),
        },
        captureMonth,
      };
    },

    transactions(user, query) {
      access.ready(user);
      const { from, to } = resolveRange(clock(), query);
      const items = transactions.listRange(user.id, from, to).map(toTransactionDto);
      const collectedAt = collects.state(user.id).lastCollectedAt;
      return {
        from,
        to,
        newItems: transactions
          .listUnacknowledged(user.id, startOfDay(clock()))
          .map(toTransactionDto),
        items,
        total: totalOf(items),
        collectedAt: collectedAt === null ? null : iso(collectedAt),
      };
    },

    acknowledge(user) {
      access.ready(user);
      transactions.acknowledgeAll(user.id, clock());
    },

    summary(user) {
      const { membership } = access.ready(user);
      return summaryOf(today(clock()), balances.sourcesFor(user.id, membership.teamId));
    },

    calendar(user, month) {
      access.ready(user);
      assertMonthAllowed(clock(), month);
      const items = transactions.listRange(user.id, firstDay(month), lastDay(month));
      const byDate = new Map<string, WelfareCalendarDayDto>();
      for (const item of [...items].reverse()) {
        const day = byDate.get(item.date) ?? { date: item.date, total: 0, items: [] };
        byDate.set(item.date, {
          ...day,
          total: day.total + item.amount,
          items: [...day.items, toTransactionDto(item)],
        });
      }
      return {
        month,
        total: totalOf(items),
        days: [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date)),
        ...monthPaging(clock(), month),
      };
    },

    capture(user, month) {
      const { membership } = access.ready(user);
      assertMonthAllowed(clock(), month);
      return captureDto(user.id, membership.teamId, month);
    },

    captureImage(user, month) {
      const { membership } = access.ready(user);
      assertMonthAllowed(clock(), month);
      const view = state.current(membership.teamId, month);
      const { record, png } = existingCapture(user.id, month, view);
      return {
        month,
        mime: 'image/png',
        base64: png.toString('base64'),
        width: record.width,
        height: record.height,
        strokes: (view && collections.signature(view.record, user.id)?.strokes) ?? null,
        ...captureSigning(record, view),
      };
    },

    sign(user, month, input) {
      const { teamId } = access.ready(user).membership;
      assertMonthAllowed(clock(), month);
      const view = state.current(teamId, month);
      existingCapture(user.id, month, view);
      const status = memberOf(view, user.id)?.status;
      if (status === 'signed') throw new AppError('WELFARE_CAPTURE_SIGNED');
      if (!view || status === undefined) throw new AppError('WELFARE_CAPTURE_SIGN_CLOSED', NOT_REQUESTED_MESSAGE);
      if (status === 'deemed') throw new AppError('WELFARE_CAPTURE_SIGN_CLOSED');
      collections.sign(view.record, user.id, { strokes: input.strokes, content: null }, clock());
      return captureDto(user.id, teamId, month);
    },

    alarms(user) {
      access.ready(user);
      return settings.alarms(user.id);
    },

    updateAlarms(user, alarms) {
      const { membership } = access.ready(user);
      settings.saveAlarms(user.id, membership.teamId, alarms);
      return settings.alarms(user.id);
    },
  };
}
