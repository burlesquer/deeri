import { randomBytes } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import type { Db } from '../../db/connection.js';
import type { Clock } from '../../lib/clock.js';
import type { AuthService } from '../auth/service.js';
import type { UserRepository } from '../auth/userRepository.js';
import { createCollectionBook } from '../collections/book.js';
import { createLedgerStore } from '../collections/ledgerStore.js';
import { createLedgerSettler, type SettleLedgers } from '../collections/settler.js';
import { createForgetCard, createWelfareLedgerReader, type WelfareLedgerContent } from './ledgerContent.js';
import { createCollectionNotifier } from '../collections/notifier.js';
import { createCollectionRepository } from '../collections/repository.js';
import type { TeamRepository } from '../teams/repository.js';
import type { TeamWelfareHooks } from '../teams/service.js';
import { SlackSender, type VerificationSender } from '../verification/sender.js';
import { createWelfareAccess } from './access.js';
import { createWelfareAccountRepository } from './accountRepository.js';
import { createWelfareAccountService } from './accountService.js';
import { createWelfareAdminService } from './adminService.js';
import { createWelfareBackfill } from './backfill.js';
import { createBalanceReader } from './balanceReader.js';
import { createWelfareCaptureRepository } from './captureRepository.js';
import { usableCapture } from './captureStatus.js';
import { createCaptureStore } from './captureStore.js';
import { createCardVault } from './cardVault.js';
import { createWelfareCleanup } from './cleanup.js';
import { createWelfareCollectionState } from './collectionState.js';
import { createWelfareCollectRepository } from './collectRepository.js';
import { createWelfareCollectService } from './collectService.js';
import { createAutoRepository } from '../collections/autoRepository.js';
import { createAutoCollection, type AutoCollection } from '../collections/autoService.js';
import { createWelfareJobs, type WelfareJobs } from './jobs.js';
import { createWelfareLedgerState } from './ledgerState.js';
import { createWelfareManagementService } from './managementService.js';
import { welfareCollectionMessages } from './messages.js';
import { registerWelfareRoutes } from './routes.js';
import { createSecretBox, SECRET_KEY_BYTES } from './secretBox.js';
import { createWelfareService } from './service.js';
import { createWelfareSettingsRepository } from './settingsRepository.js';
import { createTeamSlackRepository } from './slackRepository.js';
import { createTeamSlackService } from './slackService.js';
import { createSlackTokenVerifier, type SlackTokenVerifier } from './slackVerifier.js';
import { createTeamMessenger, type SlackSenderFactory } from './teamMessenger.js';
import { createWelfareTransactionRepository } from './transactionRepository.js';

/** 복리후생비가 바깥에서 받아야 하는 것. 생략하면 "임시 폴더 + 임시 키"로 돈다(테스트·도구용). */
export interface WelfareOptions {
  /** 월 캡처 PNG를 두는 폴더 */
  capturesDir?: string;
  /** 팀 슬랙 토큰과 카드번호를 암호화하는 키 (32바이트) */
  secretKey?: Buffer;
  slackVerifier?: SlackTokenVerifier;
  /** 팀이 등록한 토큰으로 발신기를 만든다. */
  slackSenderFor?: SlackSenderFactory;
}

export interface WelfareLogger {
  info(fields: object, message: string): void;
  warn(fields: object, message: string): void;
}

interface Deps {
  db: Db;
  users: UserRepository;
  teams: TeamRepository;
  sender: VerificationSender;
  clock: Clock;
  log: WelfareLogger;
  options: WelfareOptions;
  /** 자동 취합 요청을 보낸 뒤에 부른다: 그 팀의 열린 앱에 알린다. */
  onAutoFired?: (teamId: string) => void;
}

export interface WelfareModule {
  /** 팀 서비스가 팀 삭제·나가기 때 부른다. */
  hooks: TeamWelfareHooks;
  jobs: WelfareJobs;
  settleLedgers: SettleLedgers;
  /** 자동 취합 요청. 타이머는 serve.ts가 건다. */
  auto: Pick<AutoCollection, 'runDue'>;
  registerRoutes(app: FastifyInstance, auth: AuthService): void;
}

export function createWelfareModule(deps: Deps): WelfareModule {
  const { db, users, teams, sender, clock, log, options } = deps;
  const secrets = createSecretBox(options.secretKey ?? randomBytes(SECRET_KEY_BYTES));
  const store = createCaptureStore(
    options.capturesDir ?? mkdtempSync(join(tmpdir(), 'deeri-welfare-captures-')),
  );

  const cards = createCardVault(secrets);
  const accounts = createWelfareAccountRepository(db);
  const transactions = createWelfareTransactionRepository(db);
  const captures = createWelfareCaptureRepository(db);
  const collections = createCollectionRepository(db, 'welfare');
  const book = createCollectionBook(collections, clock, ({ scope }, userId) => captures.find(userId, scope) !== null);
  const state = createWelfareCollectionState(book);
  const collects = createWelfareCollectRepository(db);
  const settings = createWelfareSettingsRepository(db);
  const slack = createTeamSlackRepository(db);
  const balances = createBalanceReader({ settings, transactions });
  const access = createWelfareAccess(accounts, settings);
  const backfill = createWelfareBackfill({ captures, collects, settings, clock });
  const messenger = createTeamMessenger({
    slack,
    secrets,
    defaultSender: sender,
    senderFor: options.slackSenderFor ?? ((token) => new SlackSender(token)),
    log,
  });
  const ledgerState = createWelfareLedgerState({ access, users, accounts, captures, collects, state, clock });
  const readLedger = createWelfareLedgerReader({ teams, users, ledgerState, balances, cards });
  const savedLedgers = createLedgerStore<WelfareLedgerContent>(collections, secrets, 'main');
  const settle = createLedgerSettler({
    db,
    collections,
    book,
    store: savedLedgers,
    contentOf: ({ record }) => {
      const content = readLedger(record.teamId, record.scope);
      return content && content.rows.length > 0 ? content : null;
    },
    clock,
    log,
  });
  const forgetCard = createForgetCard(collections, savedLedgers, clock);
  const notifier = createCollectionNotifier({
    users,
    messenger,
    messagesFor: (view, userId) =>
      welfareCollectionMessages(view.record.scope, usableCapture(captures.find(userId, view.record.scope), view) !== null),
  });

  const auto: AutoCollection = createAutoCollection({
    autos: createAutoRepository(db, 'welfare'),
    fire: (teamId, request) => {
      services.management.fireAuto(teamId, request);
      deps.onAutoFired?.(teamId);
    },
    clock,
    log,
    feature: 'welfare',
  });

  const services = {
    welfare: createWelfareService({
      access,
      users,
      teams,
      accounts,
      transactions,
      captures,
      collections,
      state,
      settings,
      store,
      balances,
      collects,
      clock,
    }),
    account: createWelfareAccountService({
      db,
      access,
      backfill,
      accounts,
      collects,
      settings,
      transactions,
      captures,
      book,
      store,
      cards,
      forgetCard,
      messenger,
      clock,
      log,
    }),
    collect: createWelfareCollectService({
      db,
      access,
      backfill,
      transactions,
      captures,
      state,
      collects,
      settings,
      store,
      balances,
      messenger,
      clock,
    }),
    management: createWelfareManagementService({
      db,
      access,
      users,
      captures,
      collections,
      store,
      book,
      ledger: ledgerState,
      savedLedgers,
      settle,
      notifier,
      auto,
      clock,
    }),
    admin: createWelfareAdminService({
      access,
      users,
      accounts,
      settings,
      transactions,
      balances,
      captures,
      state,
      ledgerState,
      collects,
      readLedger,
      clock,
    }),
    slack: createTeamSlackService({
      managerTeamId: (user) => access.manager(user).membership.teamId,
      forbiddenMessage: '복후비 관리자만 할 수 있습니다.',
      testMessage: (teamName) => `✅ Deeri 복리후생비 알림 봇이 연결됐습니다. (${teamName})`,
      users,
      teams,
      slack,
      secrets,
      verifier: options.slackVerifier ?? createSlackTokenVerifier(),
      clock,
    }),
  };

  return {
    hooks: createWelfareCleanup({ db, store, book, collections, forgetCard, log }),
    settleLedgers: settle,
    auto,
    jobs: createWelfareJobs({
      users,
      access,
      accounts,
      transactions,
      captures,
      collections,
      collects,
      settings,
      store,
      balances,
      messenger,
      clock,
      log,
    }),
    registerRoutes: (app, auth) => registerWelfareRoutes(app, services, auth),
  };
}
