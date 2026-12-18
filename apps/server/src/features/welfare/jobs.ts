import { DAY_MS, type Clock } from '../../lib/clock.js';
import type { UserRepository } from '../auth/userRepository.js';
import type { CollectionRepository } from '../collections/repository.js';
import type { WelfareAccess } from './access.js';
import type { WelfareAccountRepository } from './accountRepository.js';
import { prevBalanceOf, summaryOf } from './balance.js';
import type { BalanceReader } from './balanceReader.js';
import type { WelfareCaptureRepository } from './captureRepository.js';
import type { CaptureStore } from './captureStore.js';
import type { WelfareCollectRepository } from './collectRepository.js';
import { minAllowedDate, minAllowedMonth, today } from './dates.js';
import { briefingMessage } from './messages.js';
import { dueJobs, type JobName } from './schedule.js';
import type { WelfareSettingsRepository } from './settingsRepository.js';
import type { TeamMessenger } from './teamMessenger.js';
import type { WelfareTransactionRepository } from './transactionRepository.js';

const JOB_MARKER_RETENTION_MS = 60 * DAY_MS;

/** 예약 작업의 본체. 타이머는 scheduler.ts가 맡고, 테스트는 이 함수들을 직접 부른다. */
export interface WelfareJobs {
  /** 올라와 있는 내역으로 아침 브리핑을 보낸다. 서버가 수집하지는 않는다. */
  briefing(): void;
  /** 작년 1월 1일 이전 내역·캡처·취합과 오래된 표시를 지운다. */
  purge(): void;
  /** 지금 돌려야 하는 작업을 모두 돌린다. */
  runDue(): Promise<void>;
}

export interface JobsLogger {
  warn(fields: object, message: string): void;
}

interface Deps {
  users: UserRepository;
  access: Pick<WelfareAccess, 'reachable'>;
  accounts: WelfareAccountRepository;
  transactions: WelfareTransactionRepository;
  captures: WelfareCaptureRepository;
  collections: Pick<CollectionRepository, 'deleteScopesBefore'>;
  collects: Pick<WelfareCollectRepository, 'deleteMonthsBefore'>;
  settings: WelfareSettingsRepository;
  store: CaptureStore;
  balances: BalanceReader;
  messenger: TeamMessenger;
  clock: Clock;
  log: JobsLogger;
}

export function createWelfareJobs(deps: Deps): WelfareJobs {
  const { users, access, accounts, transactions, captures, collections, collects, settings, store, balances, messenger, clock, log } =
    deps;

  /** 받는 사람: 인증됐고, 잠기지 않았고, 전월 잔액이 기입됐고, 브리핑 알림을 켰다. 각자 자기 숫자만 받는다. */
  const briefing = (): void => {
    for (const account of accounts.listAll()) {
      if (!access.reachable(account.userId) || !settings.alarms(account.userId).briefing) continue;
      const user = users.findById(account.userId);
      if (!user) continue;
      const summary = summaryOf(today(clock()), balances.sourcesFor(account.userId, account.teamId));
      messenger.send(account.teamId, user.slackId, briefingMessage(user.nickname, summary));
    }
  };

  /** 내역을 지우기 전에, 지워질 달에 기입된 전월 잔액을 보관 범위의 첫 달로 굴려 둔다. */
  const carryAnchorsForward = (minMonth: string): void => {
    const old = settings.listPrevBalances().filter(({ month }) => month < minMonth);
    for (const entry of new Map(old.map((item) => [item.userId, item])).values()) {
      const sources = balances.sourcesFor(entry.userId, entry.teamId);
      settings.carryForward(entry.userId, { month: minMonth, amount: prevBalanceOf(minMonth, sources) });
    }
  };

  const purge = (): void => {
    const now = clock();
    const minMonth = minAllowedMonth(now);
    carryAnchorsForward(minMonth);
    transactions.deleteBefore(minAllowedDate(now));
    for (const capture of captures.listBefore(minMonth)) store.remove(capture.filePath);
    captures.deleteBefore(minMonth);
    collections.deleteScopesBefore(minMonth);
    collects.deleteMonthsBefore(minMonth);
    settings.deleteRunsBefore(now - JOB_MARKER_RETENTION_MS);
  };

  const jobs: Record<JobName, () => void> = { purge, briefing };

  return {
    briefing,
    purge,

    async runDue() {
      for (const due of dueJobs(clock(), settings.hasRun)) {
        // 먼저 표시한다. 도중에 서버가 죽어도 같은 알림을 두 번 보내지 않는다.
        settings.markRun(due.job, due.runKey, clock());
        try {
          jobs[due.job]();
        } catch (error) {
          const reason = error instanceof Error ? error.message : String(error);
          log.warn({ job: due.job, reason }, 'welfare job failed');
        }
      }
    },
  };
}
