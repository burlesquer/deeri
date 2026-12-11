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
import type { UserRecord } from '../auth/userRepository.js';
import type { WelfareAccess } from './access.js';
import type { WelfareAccountRepository } from './accountRepository.js';
import type { WelfareCollectRepository } from './collectRepository.js';
import { isAcceptableCaptureSize } from './pngHeader.js';
import type { SignatureRenderer } from './signatureRenderer.js';
import { summaryOf } from './balance.js';
import type { BalanceReader } from './balanceReader.js';
import type { CaptureRecord, WelfareCaptureRepository } from './captureRepository.js';
import {
  captureStatusOf,
  openSignWindowStart,
  signDeadlineOf,
} from './captureStatus.js';
import type { CaptureStore } from './captureStore.js';
import {
  assertMonthAllowed,
  firstDay,
  lastDay,
  monthPaging,
  resolveRange,
  startOfDay,
  today,
} from './dates.js';
import { iso, toTransactionDto, totalOf } from './presenter.js';
import type { WelfareSettingsRepository } from './settingsRepository.js';
import { isSignatureTooLong } from './signature.js';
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
  /** 캡처 위에 서명을 그려 넣는다. 서명 전 이미지는 남지 않고, 되돌릴 수 없다. */
  sign(user: UserRecord, month: string, input: WelfareSignRequest): Promise<WelfareCaptureDto>;
  alarms(user: UserRecord): WelfareAlarmsDto;
  updateAlarms(user: UserRecord, alarms: WelfareAlarmsDto): WelfareAlarmsDto;
}

interface Deps {
  access: WelfareAccess;
  accounts: WelfareAccountRepository;
  transactions: WelfareTransactionRepository;
  captures: WelfareCaptureRepository;
  settings: WelfareSettingsRepository;
  store: CaptureStore;
  balances: BalanceReader;
  collects: Pick<WelfareCollectRepository, 'state'>;
  renderSignature: SignatureRenderer;
  clock: Clock;
}

export function createWelfareService(deps: Deps): WelfareService {
  const { access, accounts, transactions, captures, settings, store, balances, collects, clock } = deps;

  const signingOf = (
    record: CaptureRecord,
  ): Pick<WelfareCaptureImageDto, 'signedAt' | 'status' | 'signDeadline'> => ({
    signedAt: record.signedAt ? iso(record.signedAt) : null,
    status: captureStatusOf(record, clock()),
    signDeadline: iso(signDeadlineOf(record)),
  });

  /** 서명할 수 있는 캡처인지: 이미 서명했거나 기한이 지났으면 던진다. */
  const assertSignable = (record: CaptureRecord): void => {
    const status = captureStatusOf(record, clock());
    if (status === 'signed') throw new AppError('WELFARE_CAPTURE_SIGNED');
    if (status === 'deemed') throw new AppError('WELFARE_CAPTURE_SIGN_CLOSED');
  };

  const captureDto = (month: string, record: CaptureRecord | null): WelfareCaptureDto => ({
    month,
    capture: record ? { createdAt: iso(record.createdAt), ...signingOf(record) } : null,
    ...monthPaging(clock(), month),
  });

  const existingCapture = (userId: string, month: string): { record: CaptureRecord; png: Buffer } => {
    const record = captures.find(userId, month);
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
      return {
        accountStatus,
        isManager: welfareManager,
        balanceReady,
        badges: {
          // 인증한 적이 없거나, 로그인 실패가 쌓여 재인증이 필요하다.
          account: !hasAccount || accountStatus === 'blocked',
          // 오늘(KST) 처음 수집된 미확인 내역만 신규다. 날짜가 바뀌면 신규에서 빠진다.
          transactions: unlocked && transactions.hasUnacknowledged(user.id, startOfDay(clock())),
          // 서명 기한 안의 서명 전 캡처만. 서명하거나 기한이 지나면(서명 간주) 꺼진다.
          capture: unlocked && captures.hasUnsigned(user.id, openSignWindowStart(clock())),
          members: welfareManager && !access.teamBalancesReady(teamId),
        },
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
      access.ready(user);
      assertMonthAllowed(clock(), month);
      return captureDto(month, captures.find(user.id, month));
    },

    captureImage(user, month) {
      access.ready(user);
      assertMonthAllowed(clock(), month);
      const { record, png } = existingCapture(user.id, month);
      return {
        month,
        mime: 'image/png',
        base64: png.toString('base64'),
        width: record.width,
        height: record.height,
        ...signingOf(record),
      };
    },

    async sign(user, month, input) {
      access.ready(user);
      assertMonthAllowed(clock(), month);
      const { record, png } = existingCapture(user.id, month);
      assertSignable(record);
      // 이미지를 풀기 전에, 저장해 둔 크기만으로 걸러 낸다.
      if (!isAcceptableCaptureSize(record)) {
        throw new AppError('VALIDATION', '캡처 이미지가 너무 커서 서명할 수 없습니다.');
      }
      if (isSignatureTooLong(input.strokes, record)) {
        throw new AppError('VALIDATION', '서명이 너무 깁니다. 다시 그려 주세요.');
      }
      const signed = await deps.renderSignature(png, input.strokes);
      // 그리는 동안 다른 요청이 끼어들 수 있다. 같은 캡처가 아직 서명 전인지 다시 본다.
      const current = captures.find(user.id, month);
      if (!current) throw new AppError('WELFARE_CAPTURE_NOT_FOUND');
      // 그리는 사이에 기한이 지났을 수도 있다.
      assertSignable(current);
      // 시각은 같은 밀리초에 겹칠 수 있다. 서명을 그려 넣은 바로 그 파일인지 내용으로 확인한다.
      if (!store.read(current.filePath)?.equals(png)) {
        throw new AppError('VALIDATION', '캡처가 새로 바뀌었습니다. 다시 열어 서명해 주세요.');
      }
      // 여기부터 끝까지 동기 코드라 다른 요청이 끼어들지 못한다. 파일을 바꾼 뒤에 서명했다고 적는다.
      store.replace(current.filePath, signed);
      captures.markSigned(user.id, month, clock());
      return captureDto(month, captures.find(user.id, month));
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
