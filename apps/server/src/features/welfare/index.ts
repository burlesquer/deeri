import { randomBytes } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import type { Db } from '../../db/connection.js';
import type { Clock } from '../../lib/clock.js';
import type { AuthService } from '../auth/service.js';
import type { UserRepository } from '../auth/userRepository.js';
import type { TeamRepository } from '../teams/repository.js';
import type { TeamWelfareHooks } from '../teams/service.js';
import { SlackSender, type VerificationSender } from '../verification/sender.js';
import { createWelfareAccess } from './access.js';
import { createWelfareAccountRepository } from './accountRepository.js';
import { createWelfareAccountService } from './accountService.js';
import { createWelfareAdminService } from './adminService.js';
import { createBalanceReader } from './balanceReader.js';
import { createWelfareCaptureRepository } from './captureRepository.js';
import { createCaptureStore } from './captureStore.js';
import { createCardVault } from './cardVault.js';
import { createWelfareCleanup } from './cleanup.js';
import { createWelfareCollectRepository } from './collectRepository.js';
import { createWelfareCollectService } from './collectService.js';
import { createWelfareJobs, type WelfareJobs } from './jobs.js';
import { registerWelfareRoutes } from './routes.js';
import { createSecretBox, SECRET_KEY_BYTES } from './secretBox.js';
import { createWelfareService } from './service.js';
import { createWelfareSettingsRepository } from './settingsRepository.js';
import { createWorkerSignatureRenderer, type SignatureRenderer } from './signatureRenderer.js';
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
  /** 캡처에 서명을 그려 넣는 방법. 기본은 별도 스레드 */
  signatureRenderer?: SignatureRenderer;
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
}

export interface WelfareModule {
  /** 팀 서비스가 팀 삭제·나가기 때 부른다. */
  hooks: TeamWelfareHooks;
  jobs: WelfareJobs;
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
  const collects = createWelfareCollectRepository(db);
  const settings = createWelfareSettingsRepository(db);
  const slack = createTeamSlackRepository(db);
  const balances = createBalanceReader({ settings, transactions });
  const access = createWelfareAccess(accounts, settings);
  const messenger = createTeamMessenger({
    slack,
    secrets,
    defaultSender: sender,
    senderFor: options.slackSenderFor ?? ((token) => new SlackSender(token)),
    log,
  });

  const services = {
    welfare: createWelfareService({
      access,
      accounts,
      transactions,
      captures,
      settings,
      store,
      balances,
      collects,
      renderSignature: options.signatureRenderer ?? createWorkerSignatureRenderer(),
      clock,
    }),
    account: createWelfareAccountService({
      db,
      access,
      accounts,
      collects,
      settings,
      transactions,
      captures,
      store,
      cards,
      messenger,
      clock,
      log,
    }),
    collect: createWelfareCollectService({
      db,
      access,
      transactions,
      captures,
      collects,
      settings,
      store,
      balances,
      messenger,
      clock,
    }),
    admin: createWelfareAdminService({
      access,
      users,
      teams,
      accounts,
      settings,
      transactions,
      balances,
      captures,
      collects,
      cards,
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
    hooks: createWelfareCleanup({ db, store, log }),
    jobs: createWelfareJobs({
      users,
      access,
      accounts,
      transactions,
      captures,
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
