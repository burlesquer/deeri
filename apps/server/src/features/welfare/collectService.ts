import type {
  WelfareCaptureUpload,
  WelfareCollectPlanDto,
  WelfareCollectResultDto,
  WelfareCollectUpload,
} from '@deeri/shared';
import { inTransaction, type Db } from '../../db/connection.js';
import type { Clock } from '../../lib/clock.js';
import { AppError } from '../../lib/errors.js';
import type { UserRecord } from '../auth/userRepository.js';
import type { VerifiedMember, WelfareAccess } from './access.js';
import { summaryOf } from './balance.js';
import type { BalanceReader } from './balanceReader.js';
import type { WelfareCaptureRepository } from './captureRepository.js';
import { captureStatusOf } from './captureStatus.js';
import type { CaptureStore } from './captureStore.js';
import type { WelfareCollectRepository } from './collectRepository.js';
import { addMonths, currentMonth, firstDay, lastDay, minAllowedMonth, monthOf, today } from './dates.js';
import { captureMessage, newItemsMessage } from './messages.js';
import { endsLikePng, isAcceptableCaptureSize, readPngSizeFromBase64 } from './pngHeader.js';
import type { WelfareSettingsRepository } from './settingsRepository.js';
import type { TeamMessenger } from './teamMessenger.js';
import type { TransactionRecord, WelfareTransactionRepository } from './transactionRepository.js';

/** 각자의 PC가 수집해서 올리는 결과를 받는다. 서버는 우리카드에 가지 않는다. */
export interface WelfareCollectService {
  /** 지금 이 PC가 할 일. 잠긴 계정이면 blocked: true와 빈 목록 */
  plan(user: UserRecord): WelfareCollectPlanDto;
  /** 한 달 치 내역. 그 달의 내역을 통째로 바꾼다. */
  upload(user: UserRecord, input: WelfareCollectUpload): WelfareCollectResultDto;
  /** 지난달 최종 캡처. 서명했거나 서명 기한이 지난 캡처는 덮어쓰지 않는다. */
  uploadCapture(user: UserRecord, input: WelfareCaptureUpload): void;
}

interface Deps {
  db: Db;
  access: WelfareAccess;
  transactions: WelfareTransactionRepository;
  captures: WelfareCaptureRepository;
  collects: WelfareCollectRepository;
  settings: Pick<WelfareSettingsRepository, 'alarms'>;
  store: Pick<CaptureStore, 'write'>;
  balances: BalanceReader;
  messenger: TeamMessenger;
  clock: Clock;
}

interface Stored {
  result: WelfareCollectResultDto;
  newItems: TransactionRecord[];
  previousTotal: number;
  total: number;
}

const rejected = (message: string): AppError => new AppError('WELFARE_UPLOAD_REJECTED', message);

export function createWelfareCollectService(deps: Deps): WelfareCollectService {
  const { db, access, transactions, captures, collects, settings, store, balances, messenger, clock } = deps;

  /** 캡처를 받을 지난달. 이미 있거나, 그 카드를 인증하기 전의 달이면 null */
  const captureMonthFor = ({ account }: VerifiedMember): string | null => {
    const now = clock();
    const previous = addMonths(currentMonth(now), -1);
    if (previous < minAllowedMonth(now)) return null;
    if (previous < monthOf(today(account.firstVerifiedAt))) return null;
    return captures.find(account.userId, previous) ? null : previous;
  };

  const assertItems = (month: string, items: WelfareCollectUpload['items']): void => {
    const now = clock();
    if (month < minAllowedMonth(now) || month > currentMonth(now)) {
      throw rejected('올릴 수 없는 달입니다.');
    }
    const seen = new Set<string>();
    for (const item of items) {
      if (monthOf(item.date) !== month || item.date > today(now)) {
        throw rejected('그 달의 내역이 아닌 것이 섞여 있습니다.');
      }
      const key = `${item.date}:${item.approvalNo}`;
      if (seen.has(key)) throw rejected('같은 내역이 두 번 들어 있습니다.');
      seen.add(key);
    }
  };

  const storeMonth = (member: VerifiedMember, { month, items }: WelfareCollectUpload): Stored => {
    const { userId, teamId, verifiedAt } = member.account;
    const now = clock();
    const state = collects.month(userId, month);
    const previousTotal = transactions.usedInMonth(userId, month);
    collects.markCollected(userId, teamId, now);
    // 내역이 있던 달이 갑자기 비면 사이트 오류일 수 있다. 연달아 두 번 비어야 지운다.
    if (items.length === 0 && previousTotal > 0 && !state.emptyPending) {
      collects.saveMonth(userId, teamId, month, { collectedAt: now, emptyPending: true });
      return { result: { newCount: 0, deferred: true }, newItems: [], previousTotal, total: previousTotal };
    }
    // (재)인증한 달과 그 전의 달은, 인증 뒤 처음 올릴 때 신규로 치지 않는다(이미 쓴 내역이 한꺼번에 뜬다).
    const firstSinceVerified = state.collectedAt === null || state.collectedAt < verifiedAt;
    const silent = firstSinceVerified && month <= monthOf(today(verifiedAt));
    const added = transactions.replaceMonth({ userId, teamId, month, items, now, silent });
    collects.saveMonth(userId, teamId, month, { collectedAt: now, emptyPending: false });
    const newItems = silent ? [] : added;
    return {
      result: { newCount: newItems.length, deferred: false },
      newItems,
      previousTotal,
      total: transactions.usedInMonth(userId, month),
    };
  };

  const announceNewItems = (user: UserRecord, teamId: string, month: string, stored: Stored): void => {
    if (stored.newItems.length === 0) return;
    if (!access.reachable(user.id) || !settings.alarms(user.id).newItems) return;
    const now = clock();
    const to = month === currentMonth(now) ? today(now) : lastDay(month);
    messenger.send(
      teamId,
      user.slackId,
      newItemsMessage({
        from: firstDay(month),
        to,
        previousTotal: stored.previousTotal,
        total: stored.total,
        remainingAmount: summaryOf(today(now), balances.sourcesFor(user.id, teamId)).remainingAmount,
        newItems: stored.newItems,
        items: transactions.listRange(user.id, firstDay(month), to),
      }),
    );
  };

  return {
    plan(user) {
      const member = access.verified(user);
      const now = clock();
      const base = { today: today(now), collectMonths: [], captureMonths: [], knownApprovalNos: {} };
      if (access.blocked(user.id)) return { blocked: true, ...base };
      const captureMonth = captureMonthFor(member);
      // 캡처할 달은 먼저 내역을 한 번 더 맞춘다(말일 늦은 결제·취소).
      const collectMonths = [...(captureMonth ? [captureMonth] : []), currentMonth(now)];
      return {
        ...base,
        blocked: false,
        collectMonths,
        captureMonths: captureMonth ? [captureMonth] : [],
        knownApprovalNos: Object.fromEntries(
          collectMonths.map((month) => [month, transactions.knownApprovalNos(user.id, month)]),
        ),
      };
    },

    upload(user, input) {
      const member = access.active(user);
      assertItems(input.month, input.items);
      const stored = inTransaction(db, () => storeMonth(member, input));
      announceNewItems(user, member.membership.teamId, input.month, stored);
      return stored.result;
    },

    uploadCapture(user, { month, pngBase64 }) {
      const { account } = access.active(user);
      const now = clock();
      if (month >= currentMonth(now) || month < minAllowedMonth(now)) {
        throw rejected('캡처는 지난달 것만 올릴 수 있습니다.');
      }
      // 전체를 풀기 전에 앞 몇 바이트로 PNG인지와 크기부터 본다.
      const size = readPngSizeFromBase64(pngBase64);
      if (!size) throw rejected('PNG 이미지가 아닙니다.');
      if (!isAcceptableCaptureSize(size)) throw rejected('캡처 이미지가 너무 큽니다.');
      const existing = captures.find(user.id, month);
      // 서명했거나 기한이 지나 서명한 것으로 보는 캡처는 그대로 둔다. PC에게는 끝난 일이다.
      if (existing && captureStatusOf(existing, now) !== 'unsigned') return;
      const png = Buffer.from(pngBase64, 'base64');
      if (!endsLikePng(png)) throw rejected('PNG 이미지가 온전하지 않습니다.');
      const file = store.write(account.teamId, user.id, month, png, size);
      captures.save({
        userId: user.id,
        teamId: account.teamId,
        month,
        ...file,
        // 다시 올려도 발급 시각은 처음 그대로다(서명 기한이 늘어나지 않는다).
        createdAt: existing?.createdAt ?? now,
        signedAt: null,
      });
      if (existing) return;
      if (access.reachable(user.id) && settings.alarms(user.id).capture) {
        messenger.send(account.teamId, user.slackId, captureMessage(month));
      }
    },
  };
}
