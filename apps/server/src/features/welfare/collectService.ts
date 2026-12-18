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
import { memberOf } from '../collections/book.js';
import type { VerifiedMember, WelfareAccess } from './access.js';
import { summaryOf } from './balance.js';
import { LEGACY_MONTHS_PER_RUN, type WelfareBackfill } from './backfill.js';
import type { BalanceReader } from './balanceReader.js';
import type { WelfareCaptureRepository } from './captureRepository.js';
import { needsOriginal } from './captureStatus.js';
import type { CaptureStore } from './captureStore.js';
import type { WelfareCollectionState } from './collectionState.js';
import type { WelfareCollectRepository } from './collectRepository.js';
import { addMonths, currentMonth, firstDay, lastDay, minAllowedMonth, monthOf, today } from './dates.js';
import { captureMessage, captureToSignMessage, newItemsMessage } from './messages.js';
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
  /** 지난달 최종 캡처. 한 번이라도 서명한 캡처는 덮어쓰지 않는다. 서명이 그림에 새겨진 예전 캡처만, 새 서명을 기다리는 동안 원본으로 바뀐다. */
  uploadCapture(user: UserRecord, input: WelfareCaptureUpload): void;
}

interface Deps {
  db: Db;
  access: WelfareAccess;
  backfill: Pick<WelfareBackfill, 'captureMonth' | 'pendingMonths' | 'runStarted'>;
  transactions: WelfareTransactionRepository;
  captures: Pick<WelfareCaptureRepository, 'find' | 'save'>;
  state: WelfareCollectionState;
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
  const { db, access, backfill, transactions, captures, state: signing, collects, settings, store, balances, messenger, clock } =
    deps;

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
    // 지지난달 이전을 처음 올리는 것은 옛 내역을 채우는 것이다. 역시 신규가 아니다.
    const fillsOldMonth = state.collectedAt === null && month < addMonths(currentMonth(now), -1);
    const silent = fillsOldMonth || (firstSinceVerified && month <= monthOf(today(verifiedAt)));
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

  /** 서명을 기다리던 사람의 캡처가 왔으면 알림 설정과 무관하게 알린다. */
  const announceCapture = (user: UserRecord, teamId: string, month: string): void => {
    if (!access.reachable(user.id)) return;
    const view = signing.current(teamId, month);
    if (view && memberOf(view, user.id)?.status === 'pending') {
      messenger.send(teamId, user.slackId, captureToSignMessage(month, view.record.deadline));
    } else if (settings.alarms(user.id).capture) {
      messenger.send(teamId, user.slackId, captureMessage(month));
    }
  };

  /** 서명이 그림에 새겨져 있어, 새 서명을 받으려면 원본을 다시 받아야 하는 달 */
  const originalMonths = (userId: string, teamId: string): string[] =>
    signing.awaitedMonths(teamId, userId).filter((month) => {
      const capture = captures.find(userId, month);
      return capture !== null && needsOriginal(capture, signing.current(teamId, month));
    });

  return {
    plan(user) {
      const { account } = access.verified(user);
      const now = clock();
      const base = { today: today(now), collectMonths: [], backfillMonths: [], captureMonths: [], knownApprovalNos: {} };
      if (access.blocked(user.id)) return { blocked: true, ...base };
      backfill.runStarted(user.id);
      const captureMonth = backfill.captureMonth(account);
      const backfillMonths = backfill.pendingMonths(account);
      // 캡처할 달은 먼저 내역을 한 번 더 맞춘다(말일 늦은 결제·취소).
      // 옛 달은 이번 달 뒤에 둔다. PC는 순서대로 하다가 실패하면 멈추므로 이번 달이 밀리지 않는다.
      const collectMonths = [
        ...(captureMonth ? [captureMonth] : []),
        currentMonth(now),
        ...backfillMonths.slice(0, LEGACY_MONTHS_PER_RUN),
      ];
      return {
        ...base,
        blocked: false,
        collectMonths,
        backfillMonths,
        captureMonths: [...(captureMonth ? [captureMonth] : []), ...originalMonths(user.id, account.teamId)],
        knownApprovalNos: Object.fromEntries(
          [...new Set([...collectMonths, ...backfillMonths])].map((month) => [month, transactions.knownApprovalNos(user.id, month)]),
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
      // 서명한 그림이 바뀌면 안 된다. PC에게는 끝난 일이다.
      const replacesBaked = existing !== null && needsOriginal(existing, signing.current(account.teamId, month));
      if (existing && !replacesBaked && signing.everSigned(existing)) return;
      const png = Buffer.from(pngBase64, 'base64');
      if (!endsLikePng(png)) throw rejected('PNG 이미지가 온전하지 않습니다.');
      const file = store.write(account.teamId, user.id, month, png, size);
      captures.save({
        userId: user.id,
        teamId: account.teamId,
        month,
        ...file,
        createdAt: existing && !replacesBaked ? existing.createdAt : now,
      });
      if (!existing || replacesBaked) announceCapture(user, account.teamId, month);
    },
  };
}
