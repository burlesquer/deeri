import {
  cardSuffixOf,
  maskCardNumber,
  WELFARE_LIMITS,
  type WelfareAccountDto,
  type WelfareCollectFailure,
  type WelfareVerifiedReport,
} from '@deeri/shared';
import { inTransaction, type Db } from '../../db/connection.js';
import type { Clock } from '../../lib/clock.js';
import { AppError } from '../../lib/errors.js';
import type { UserRecord } from '../auth/userRepository.js';
import type { CollectionBook } from '../collections/book.js';
import type { WelfareAccess } from './access.js';
import type { ReleasedCardRecord, WelfareAccountRepository } from './accountRepository.js';
import type { WelfareBackfill } from './backfill.js';
import type { ForgetCard } from './ledgerContent.js';
import type { WelfareCaptureRepository } from './captureRepository.js';
import type { CaptureStore } from './captureStore.js';
import type { CardVault } from './cardVault.js';
import type { WelfareCollectRepository } from './collectRepository.js';
import { blockedMessage } from './messages.js';
import { iso } from './presenter.js';
import type { WelfareSettingsRepository } from './settingsRepository.js';
import type { TeamMessenger } from './teamMessenger.js';
import type { WelfareTransactionRepository } from './transactionRepository.js';

/**
 * 우리카드 계정 상태. 인증 자체는 각자의 PC가 하고, 서버는 그 결과(성공·실패)만 받아 적는다.
 * 아이디는 가린 값만, 비밀번호는 아예 오지 않는다. 카드번호 전체는 장부에 찍으려고 암호화해 둔다.
 */
export interface WelfareAccountService {
  describe(user: UserRecord): WelfareAccountDto;
  /** PC가 인증에 성공했다. 실패 횟수와 잠금이 풀린다. 카드가 바뀌었으면 예전 카드의 내역·캡처를 비운다. */
  reportVerified(user: UserRecord, report: WelfareVerifiedReport): WelfareAccountDto;
  /** PC가 수집(또는 인증)에 실패했다. 로그인 실패는 세고, 한도에 닿으면 잠근다. */
  reportFailure(user: UserRecord, failure: WelfareCollectFailure): WelfareAccountDto;
  /**
   * 인증 해제: 미인증으로 돌아간다. 수집한 내역과 캡처는 그대로 두고, 전월 잔액은 지운다(다시 인증하면 새로 받는다).
   * 로그인 실패 횟수와 잠금은 그대로다. 복후비 관리자는 권한을 넘기기 전에는 해제할 수 없다(FORBIDDEN).
   * 인증돼 있지 않으면 아무것도 바꾸지 않는다.
   */
  unverify(user: UserRecord): WelfareAccountDto;
}

export const MANAGER_CANNOT_UNVERIFY_MESSAGE =
  '복후비 관리자는 인증을 해제할 수 없습니다. 권한을 다른 팀원에게 넘긴 뒤 해제해 주세요.';

export interface AccountLogger {
  warn(fields: object, message: string): void;
}

interface Deps {
  db: Db;
  access: WelfareAccess;
  backfill: Pick<WelfareBackfill, 'absorbFailure'>;
  accounts: WelfareAccountRepository;
  collects: WelfareCollectRepository;
  settings: Pick<WelfareSettingsRepository, 'deletePrevBalance'>;
  transactions: Pick<WelfareTransactionRepository, 'deleteUser'>;
  captures: Pick<WelfareCaptureRepository, 'deleteUser'>;
  book: Pick<CollectionBook, 'memberLeft' | 'signatureVoided'>;
  store: Pick<CaptureStore, 'removeUser'>;
  cards: CardVault;
  forgetCard: ForgetCard;
  messenger: TeamMessenger;
  clock: Clock;
  log: AccountLogger;
}

export function createWelfareAccountService(deps: Deps): WelfareAccountService {
  const { db, access, backfill, accounts, collects, settings, transactions, captures, book, store, cards, forgetCard, messenger, clock, log } =
    deps;

  const describe = (user: UserRecord): WelfareAccountDto => {
    access.member(user);
    const account = accounts.find(user.id);
    const cardNumber = account ? cards.open(account) : null;
    return {
      status: access.statusOf(user.id),
      loginFailures: accounts.loginFailures(user.id),
      verified: account
        ? {
            cardLoginIdMasked: account.loginIdMasked,
            cardSuffix: account.cardSuffix,
            cardNumberMasked: cardNumber === null ? null : maskCardNumber(cardNumber),
            verifiedAt: iso(account.verifiedAt),
          }
        : null,
      // 실패 문구는 그 PC에서 일어난 일이라 데스크톱이 채운다.
      lastFailure: null,
    };
  };

  /** 끝 4자리가 다르면 다른 카드다. 끝 4자리가 같아도, 두 번호를 다 아는데 서로 다르면 다른 카드다. */
  const isAnotherCard = (existing: ReleasedCardRecord, cardNumber: string): boolean => {
    if (existing.cardSuffix !== cardSuffixOf(cardNumber)) return true;
    const known = cards.open(existing);
    return known !== null && known !== cardNumber;
  };

  return {
    describe,

    reportVerified(user, report) {
      const { teamId } = access.member(user);
      const now = clock();
      const cardChanged = inTransaction(db, () => {
        const existing = accounts.find(user.id);
        // 인증을 해제했던 사람이면, 남겨 둔 내역·캡처가 어느 카드의 것인지와 견준다.
        const previous = existing ?? accounts.released(user.id);
        const changed = previous !== null && isAnotherCard(previous, report.cardNumber);
        if (changed) {
          // 예전 카드의 내역이 새 카드의 잔액 계산에 섞이면 안 된다. 기입된 전월 잔액은 남긴다.
          transactions.deleteUser(user.id);
          captures.deleteUser(user.id);
          collects.deleteUser(user.id);
          // 서명한 캡처가 없어졌다. 서명을 받는 중이면 새 캡처에 다시 서명한다.
          book.signatureVoided(teamId, user.id);
          // 끝난 취합에 남겨 둔 장부에서도 예전 카드의 전체 번호를 지운다.
          forgetCard(teamId, user.id);
        }
        accounts.save({
          userId: user.id,
          teamId,
          loginIdMasked: report.cardLoginIdMasked,
          cardSuffix: cardSuffixOf(report.cardNumber),
          cardNumberEnc: cards.seal(user.id, report.cardNumber),
          verifiedAt: now,
          // 해제했다가 다시 인증하면 처음 인증한 것으로 친다.
          firstVerifiedAt: existing && !changed ? existing.firstVerifiedAt : now,
        });
        accounts.forgetReleased(user.id);
        accounts.clearLoginFailures(user.id);
        collects.clearError(user.id);
        return changed;
      });
      if (cardChanged) {
        try {
          store.removeUser(teamId, user.id);
        } catch (error) {
          const reason = error instanceof Error ? error.message : String(error);
          log.warn({ userId: user.id, reason }, 'could not remove captures of the previous card');
        }
      }
      return describe(user);
    },

    reportFailure(user, failure) {
      const { teamId } = access.member(user);
      const now = clock();
      // detail은 PC가 만든 로그용 문구다. 계약상 아이디/비밀번호/카드번호가 들어 있지 않다.
      log.warn(
        { userId: user.id, reason: failure.reason, detail: failure.detail, month: failure.month },
        'welfare collection failed on the user PC',
      );
      // 옛 내역을 채우다 난 사이트 오류는 본인도 관리자도 할 일이 없다. 로그에만 남기고 화면에는 띄우지 않는다.
      const account = accounts.find(user.id);
      if (failure.reason === 'SITE_ERROR' && account?.teamId === teamId && backfill.absorbFailure(account, failure.month)) {
        return describe(user);
      }
      collects.markFailed(user.id, teamId, failure.reason, now);
      if (failure.reason === 'LOGIN_FAILED') {
        const count = accounts.addLoginFailure(user.id, now);
        // 막 잠긴 순간에만 한 번 알린다. 알림 설정과 무관하다.
        if (count === WELFARE_LIMITS.loginFailuresBeforeBlock) {
          messenger.send(teamId, user.slackId, blockedMessage());
        }
      }
      return describe(user);
    },

    unverify(user) {
      const { teamId, welfareManager } = access.member(user);
      inTransaction(db, () => {
        if (!accounts.find(user.id)) return;
        if (welfareManager) throw new AppError('FORBIDDEN', MANAGER_CANNOT_UNVERIFY_MESSAGE);
        // 로그인 실패 횟수(welfare_login_failures)는 지우지 않는다: 해제로 잠금을 풀 수 없다.
        accounts.release(user.id, clock());
        settings.deletePrevBalance(user.id);
        // 장부에서 빠졌으므로 서명을 기다리지 않는다.
        book.memberLeft(teamId, user.id);
        forgetCard(teamId, user.id);
      });
      return describe(user);
    },
  };
}
