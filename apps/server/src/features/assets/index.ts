import { randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Db } from '../../db/connection.js';
import type { Clock } from '../../lib/clock.js';
import type { AuthService } from '../auth/service.js';
import type { UserRepository } from '../auth/userRepository.js';
import { createAutoRepository } from '../collections/autoRepository.js';
import { createAutoCollection, type AutoCollection } from '../collections/autoService.js';
import { createCollectionBook, type CollectionView } from '../collections/book.js';
import { createLedgerStore } from '../collections/ledgerStore.js';
import { createCollectionMessages } from '../collections/messages.js';
import { createCollectionNotifier } from '../collections/notifier.js';
import { createCollectionRepository } from '../collections/repository.js';
import { createLedgerSettler, type SettleLedgers } from '../collections/settler.js';
import type { TeamRepository } from '../teams/repository.js';
import type { TeamAssetHooks } from '../teams/service.js';
import { SlackSender, type VerificationSender } from '../verification/sender.js';
import { createSecretBox, SECRET_KEY_BYTES, type SecretBox } from '../welfare/secretBox.js';
import { createTeamSlackRepository } from '../welfare/slackRepository.js';
import { createTeamSlackService } from '../welfare/slackService.js';
import { createSlackTokenVerifier, type SlackTokenVerifier } from '../welfare/slackVerifier.js';
import {
  createTeamMessenger,
  type MessengerLogger,
  type SlackSenderFactory,
} from '../welfare/teamMessenger.js';
import { ASSET_MANAGER_ONLY, createAssetAccess } from './access.js';
import { createAssetTeamHooks } from './cleanup.js';
import { createAssetCollectionService } from './collectionService.js';
import { createAssetCollectionState } from './collectionState.js';
import { createAssetInventory } from './inventory.js';
import { createAssetItemRepository } from './itemRepository.js';
import { createAssetLedgerContent, type SavedAssetLedger } from './ledgerContent.js';
import { toAssetDtos } from './inventory.js';
import { createAssetListService } from './listService.js';
import { createAssetManagementService } from './managementService.js';
import { ASSET_SIGN_GUIDE, collectionRequestMessage, slackConnectedMessage } from './messages.js';
import { createAssetOptionsRepository } from './optionsRepository.js';
import { registerAssetRoutes } from './routes.js';

/** 팀 자산이 바깥에서 받는 것. 복리후생비와 같은 키·슬랙 연결 방법을 쓴다(저장은 따로 한다). */
export interface AssetOptions {
  /** 자산 슬랙 봇 토큰을 암호화하는 키 (32바이트). 생략하면 임시 키 */
  secretKey?: Buffer;
  slackVerifier?: SlackTokenVerifier;
  slackSenderFor?: SlackSenderFactory;
}

interface Deps {
  db: Db;
  users: UserRepository;
  teams: TeamRepository;
  sender: VerificationSender;
  clock: Clock;
  log: MessengerLogger;
  options: AssetOptions;
  /** 자동 취합 요청을 보낸 뒤에 부른다: 그 팀의 열린 앱에 알린다. */
  onAutoFired?: (teamId: string) => void;
}

export interface AssetModule {
  /** 팀 서비스가 팀 삭제·나가기 때 부른다. */
  hooks: TeamAssetHooks;
  settleLedgers: SettleLedgers;
  /** 자동 취합 요청. 타이머는 serve.ts가 건다. */
  auto: Pick<AutoCollection, 'runDue'>;
  registerRoutes(app: FastifyInstance, auth: AuthService): void;
}

/**
 * 자산 토큰의 암호문은 `asset:{팀 ID}`에 묶는다. 같은 키로 암호화한 복후비 토큰(`{팀 ID}`에 묶임)의
 * 암호문을 이 표로 옮겨 붙이거나 그 반대로 해도 풀리지 않는다.
 */
function assetSecrets(secrets: SecretBox): SecretBox {
  const ownerOf = (teamId: string): string => `asset:${teamId}`;
  return {
    encrypt: (plaintext, teamId) => secrets.encrypt(plaintext, ownerOf(teamId)),
    decrypt: (stored, teamId) => secrets.decrypt(stored, ownerOf(teamId)),
  };
}

export function createAssetModule(deps: Deps): AssetModule {
  const { db, users, teams, sender, clock, log, options } = deps;
  const secrets = assetSecrets(createSecretBox(options.secretKey ?? randomBytes(SECRET_KEY_BYTES)));

  const access = createAssetAccess();
  const items = createAssetItemRepository(db);
  const collections = createCollectionRepository(db, 'asset');
  const book = createCollectionBook(collections, clock);
  const slack = createTeamSlackRepository(db, 'asset_team_slack');
  const state = createAssetCollectionState(book, collections);
  const inventory = createAssetInventory({ users, items });
  const messenger = createTeamMessenger({
    slack,
    secrets,
    defaultSender: sender,
    senderFor: options.slackSenderFor ?? ((token) => new SlackSender(token)),
    log,
    feature: 'asset',
  });

  const messages = {
    ...createCollectionMessages({ name: '자산', guide: ASSET_SIGN_GUIDE }),
    requested: collectionRequestMessage,
  };
  const notifier = createCollectionNotifier({ users, messenger, messagesFor: () => messages });
  const ledgerContent = createAssetLedgerContent({ teams, users, inventory });
  const ledgers = createLedgerStore<SavedAssetLedger>(collections, secrets, 'main');
  const contentOf = ({ record: { teamId }, members }: CollectionView): SavedAssetLedger | null => {
    const content = ledgerContent(teamId);
    const deemed = members.flatMap(({ userId, status }) => {
      const user = status === 'deemed' ? users.findById(userId) : null;
      return user?.membership?.teamId === teamId ? [{ userId, assets: toAssetDtos(inventory.listOf(teamId, user)) }] : [];
    });
    return content && { ...content, deemed };
  };
  const settle = createLedgerSettler({ db, collections, book, store: ledgers, contentOf, clock, log });
  const collection = createAssetCollectionService({
    db,
    access,
    users,
    teams,
    collections,
    book,
    state,
    inventory,
    ledgerContent,
    ledgers,
    settle,
    clock,
  });

  const auto: AutoCollection = createAutoCollection({
    autos: createAutoRepository(db, 'asset'),
    fire: (teamId, request) => {
      services.management.fireAuto(teamId, request);
      deps.onAutoFired?.(teamId);
    },
    clock,
    log,
    feature: 'asset',
  });

  const services = {
    list: createAssetListService({
      db,
      access,
      options: createAssetOptionsRepository(db),
      items,
      inventory,
      state,
      clock,
    }),
    collection,
    management: createAssetManagementService({
      db,
      access,
      users,
      book,
      collections,
      ledgers,
      settle,
      state,
      notifier,
      auto,
      teamOf: collection.teamOf,
      clock,
    }),
    slack: createTeamSlackService({
      managerTeamId: (user) => access.manager(user).teamId,
      forbiddenMessage: ASSET_MANAGER_ONLY,
      testMessage: slackConnectedMessage,
      users,
      teams,
      slack,
      secrets,
      verifier: options.slackVerifier ?? createSlackTokenVerifier(),
      clock,
    }),
  };

  return {
    hooks: createAssetTeamHooks(db, book, state),
    settleLedgers: settle,
    auto,
    registerRoutes: (app, auth) => registerAssetRoutes(app, services, auth),
  };
}
