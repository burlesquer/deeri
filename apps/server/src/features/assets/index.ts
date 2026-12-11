import { randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Db } from '../../db/connection.js';
import type { Clock } from '../../lib/clock.js';
import type { AuthService } from '../auth/service.js';
import type { UserRepository } from '../auth/userRepository.js';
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
import { createAssetCollectionRepository } from './collectionRepository.js';
import { createAssetCollectionService } from './collectionService.js';
import { createCollectionState } from './collectionState.js';
import { createAssetInventory } from './inventory.js';
import { createAssetItemRepository } from './itemRepository.js';
import { createAssetListService } from './listService.js';
import { slackConnectedMessage } from './messages.js';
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
}

export interface AssetModule {
  /** 팀 서비스가 팀 삭제·나가기 때 부른다. */
  hooks: TeamAssetHooks;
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
  const collections = createAssetCollectionRepository(db);
  const slack = createTeamSlackRepository(db, 'asset_team_slack');
  const state = createCollectionState(collections, clock);
  const inventory = createAssetInventory({ users, items });
  const messenger = createTeamMessenger({
    slack,
    secrets,
    defaultSender: sender,
    senderFor: options.slackSenderFor ?? ((token) => new SlackSender(token)),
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
    collection: createAssetCollectionService({
      db,
      access,
      users,
      teams,
      collections,
      state,
      inventory,
      messenger,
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
    hooks: createAssetTeamHooks(db, state),
    registerRoutes: (app, auth) => registerAssetRoutes(app, services, auth),
  };
}
