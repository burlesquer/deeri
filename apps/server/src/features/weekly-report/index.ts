import { randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Db } from '../../db/connection.js';
import type { Clock } from '../../lib/clock.js';
import type { AuthService } from '../auth/service.js';
import type { UserRepository } from '../auth/userRepository.js';
import { createCollectionBook } from '../collections/book.js';
import { createLedgerStore } from '../collections/ledgerStore.js';
import { createCollectionNotifier } from '../collections/notifier.js';
import { createCollectionRepository } from '../collections/repository.js';
import { createLedgerSettler, type SettleLedgers } from '../collections/settler.js';
import type { TeamRepository } from '../teams/repository.js';
import type { TeamFeatureHooks } from '../teams/service.js';
import { SlackSender, type VerificationSender } from '../verification/sender.js';
import { createSecretBox, SECRET_KEY_BYTES, type SecretBox } from '../welfare/secretBox.js';
import { createTeamSlackRepository } from '../welfare/slackRepository.js';
import { createTeamSlackService } from '../welfare/slackService.js';
import { createSlackTokenVerifier, type SlackTokenVerifier } from '../welfare/slackVerifier.js';
import { createTeamMessenger, type MessengerLogger, type SlackSenderFactory } from '../welfare/teamMessenger.js';
import { createWeeklyReportAccess, WEEKLY_REPORT_MANAGER_ONLY } from './access.js';
import { createWeeklyReportTeamHooks } from './cleanup.js';
import { createAutoRepository } from '../collections/autoRepository.js';
import { createAutoCollection, type AutoCollection } from '../collections/autoService.js';
import { createStartCollection, createWeeklyReportCollectionService } from './collectionService.js';
import { createWeeklyReportCollectService } from './collectService.js';
import { createCompileRepository } from './compileRepository.js';
import { createWeeklyReportCompileService } from './compileService.js';
import { createEntryRepository } from './entryRepository.js';
import { createWeeklyReportEntryService } from './entryService.js';
import type { FinalLedgerInput } from './finalLedger.js';
import { createFinalLedgers, createWeeklyLedgerReader, type DetailContent } from './ledgerContent.js';
import { slackConnectedMessage, weeklyReportCollectionMessages } from './messages.js';
import { createWeeklyReportOptionsRepository } from './optionsRepository.js';
import { createWeeklyReportOptionsService } from './optionsService.js';
import { createProjectLinker } from './projectLinker.js';
import { registerWeeklyReportRoutes } from './routes.js';
import { createWeeklyReportState } from './state.js';
import { currentWeek } from './week.js';

/** 주간보고서가 바깥에서 받는 것. 복리후생비와 같은 키·슬랙 연결 방법을 쓴다(저장은 따로 한다). */
export interface WeeklyReportOptions {
  /** 슬랙 봇 토큰을 암호화하는 키 (32바이트). 생략하면 임시 키 */
  secretKey?: Buffer;
  slackVerifier?: SlackTokenVerifier;
  slackSenderFor?: SlackSenderFactory;
}

interface Deps {
  db: Db;
  users: UserRepository;
  teams: TeamRepository;
  sender: VerificationSender;
  /** 공휴일인지 (KST 날짜) */
  isHoliday: (date: string) => boolean;
  clock: Clock;
  log: MessengerLogger;
  options: WeeklyReportOptions;
  /** 자동 취합 요청을 보낸 뒤에 부른다: 그 팀의 열린 앱에 알린다. */
  onAutoFired?: (teamId: string) => void;
}

export interface WeeklyReportModule {
  /** 팀 서비스가 팀 삭제·나가기 때 부른다. */
  hooks: TeamFeatureHooks;
  settleLedgers: SettleLedgers;
  /** 자동 취합 요청. 타이머는 serve.ts가 건다. */
  auto: Pick<AutoCollection, 'runDue'>;
  registerRoutes(app: FastifyInstance, auth: AuthService): void;
}

/** 암호문을 `weekly-report:{팀 ID}`에 묶어, 복후비·자산 토큰의 암호문과 서로 옮겨 붙여도 풀리지 않게 한다. */
function weeklyReportSecrets(secrets: SecretBox): SecretBox {
  const ownerOf = (teamId: string): string => `weekly-report:${teamId}`;
  return {
    encrypt: (plaintext, teamId) => secrets.encrypt(plaintext, ownerOf(teamId)),
    decrypt: (stored, teamId) => secrets.decrypt(stored, ownerOf(teamId)),
  };
}

export function createWeeklyReportModule(deps: Deps): WeeklyReportModule {
  const { db, users, teams, sender, isHoliday, clock, log, options: external } = deps;
  const secrets = weeklyReportSecrets(createSecretBox(external.secretKey ?? randomBytes(SECRET_KEY_BYTES)));

  const access = createWeeklyReportAccess();
  const entries = createEntryRepository(db);
  const options = createWeeklyReportOptionsRepository(db);
  const collections = createCollectionRepository(db, 'weekly-report');
  const book = createCollectionBook(collections, clock);
  const compileRepository = createCompileRepository(db);
  const slack = createTeamSlackRepository(db, 'weekly_report_team_slack');
  const state = createWeeklyReportState({ users, entries, book, isHoliday, clock });
  const linker = createProjectLinker(entries, compileRepository);
  const messenger = createTeamMessenger({
    slack,
    secrets,
    defaultSender: sender,
    senderFor: external.slackSenderFor ?? ((token) => new SlackSender(token)),
    log,
    feature: 'weekly report',
  });
  const notifier = createCollectionNotifier({
    users,
    messenger,
    messagesFor: ({ record }) => weeklyReportCollectionMessages(record.scope, record.scope === currentWeek(clock())),
  });
  const compile = createWeeklyReportCompileService({
    db,
    access,
    entries,
    options,
    compile: compileRepository,
    state,
    clock,
  });

  const ledgers = createWeeklyLedgerReader({ teams, entries, compile });
  const details = createLedgerStore<DetailContent>(collections, secrets, 'main');
  const settle = createLedgerSettler({
    db,
    collections,
    book,
    store: details,
    contentOf: ({ record }) => ledgers.detail(state.at(record.teamId, record.scope)),
    clock,
    log,
  });
  const finals = createFinalLedgers({
    state,
    reader: ledgers,
    store: createLedgerStore<FinalLedgerInput>(collections, secrets, 'final'),
    clock,
  });
  const start = createStartCollection({ db, book, notifier, finals, settle });
  const collect = createWeeklyReportCollectService({ access, entries, collections, compile, ledgers, state, clock });

  const auto: AutoCollection = createAutoCollection({
    autos: createAutoRepository(db, 'weekly-report'),
    fire: (teamId, request) => {
      services.collection.fireAuto(teamId, request);
      deps.onAutoFired?.(teamId);
    },
    clock,
    log,
    feature: 'weekly-report',
  });

  const services = {
    entries: createWeeklyReportEntryService({ db, access, users, teams, entries, collections, options, state, clock }),
    compile,
    collect,
    collection: createWeeklyReportCollectionService({
      db,
      access,
      users,
      entries,
      collections,
      book,
      notifier,
      finals,
      settle,
      details,
      state,
      start,
      auto,
      clock,
      teamOf: collect.teamOf,
    }),
    options: createWeeklyReportOptionsService({ db, access, entries, options, linker, clock }),
    slack: createTeamSlackService({
      managerTeamId: (user) => access.manager(user).teamId,
      forbiddenMessage: WEEKLY_REPORT_MANAGER_ONLY,
      testMessage: slackConnectedMessage,
      users,
      teams,
      slack,
      secrets,
      verifier: external.slackVerifier ?? createSlackTokenVerifier(),
      clock,
    }),
  };

  return {
    hooks: createWeeklyReportTeamHooks(db, book, clock),
    settleLedgers: settle,
    auto,
    registerRoutes: (app, auth) => registerWeeklyReportRoutes(app, services, auth),
  };
}
