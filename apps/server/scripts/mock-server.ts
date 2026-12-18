/**
 * 목업(테스트용) 서버. 우리카드도 Slack도 쓰지 않고 화면을 끝까지 눌러 볼 수 있게 한다.
 *
 *   npm run mock -w @deeri/server          # 서버 시작 (목업 DB가 비어 있으면 먼저 채운다)
 *   npm run mock:reset -w @deeri/server    # 목업 DB와 캡처를 지우고 다시 채운다 (서버를 끈 뒤에)
 *   npm run mock:fresh -w @deeri/server    # mock:reset과 같지만, 아무 취합도 요청하지 않은 처음 상태로 채운다
 *   npm run mock:ready -w @deeri/server    # 지난달 장부가 mock_admin의 서명만 남도록 만든다
 *
 * 개발 DB(data/deeri.sqlite)는 건드리지 않는다: 자기 폴더(data/mock)와 자기 포트(8788)를 쓴다.
 * 시계는 실제 시각이다: 앱은 PC 시계로 「오늘」을 정하므로, 서버만 다른 날짜면 결제내역 조회 등이 거절된다.
 * .env는 읽지 않으므로 그 안의 Slack 토큰도 쓰이지 않는다. 운영에서는 실행되지 않는다.
 */
import { existsSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Config } from '../src/config.js';
import { openDatabase, type Db } from '../src/db/connection.js';
import { migrate } from '../src/db/migrate.js';
import { hashPassword } from '../src/lib/crypto.js';
import { createCardVault } from '../src/features/welfare/cardVault.js';
import { createSecretBox } from '../src/features/welfare/secretBox.js';
import { capturesDirFor, resolveWelfareKey } from '../src/features/welfare/welfareKey.js';
import { serve } from '../src/serve.js';
import { FRESH_ACCOUNTS, seededAccounts } from './mock/fresh.js';
import { legacySource, MOCK_DATA_DIR, mockConfig, MockRefusedError } from './mock/env.js';
import { readLegacy } from './mock/legacy.js';
import { MOCK_PASSWORD } from './mock/plan.js';
import { accountsReport, readyReport, seedReport } from './mock/report.js';
import { isEmptyDatabase, makeLedgerReady, seedMock } from './mock/seed.js';
import { seedCollections } from './mock/seedCollections.js';

const COMMANDS = ['start', 'reset', 'fresh', 'ready'] as const;
type Command = (typeof COMMANDS)[number];
const REPO_ROOT = resolve(import.meta.dirname, '..', '..', '..');

const say = (text: string): void => {
  process.stdout.write(`${text}\n`);
};

function refuse(reason: string): never {
  process.stderr.write(`[mock] refused: ${reason}\n`);
  process.exit(1);
}

/** 목업 DB가 비어 있으면 채우고, 로그인 안내를 찍는다. fresh: 취합을 하나도 요청하지 않은 상태 */
async function prepare(config: Config, fresh: boolean): Promise<void> {
  const db = openDatabase(config.databasePath);
  try {
    migrate(db);
    if (isEmptyDatabase(db)) await seed(db, config, fresh);
    say(accountsReport(seededAccounts(db)));
  } finally {
    db.close();
  }
}

async function seed(db: Db, config: Config, fresh: boolean): Promise<void> {
  say('[mock] preparing mock data (this can take a few seconds)...');
  const source = legacySource(process.env, REPO_ROOT);
  const secretKey = resolveWelfareKey(config, () => undefined);
  const vault = createCardVault(createSecretBox(secretKey));
  const now = Date.now();
  const counts = seedMock(db, {
    now,
    passwordHash: await hashPassword(MOCK_PASSWORD),
    capturesDir: capturesDirFor(config.databasePath),
    sealCard: vault.seal,
    legacy: source.dir === null ? [] : readLegacy(source.dir),
    useLegacyCaptures: source.useCaptures,
    ...(fresh && { accounts: FRESH_ACCOUNTS, withCollections: false }),
  });
  if (!fresh) await seedCollections(db, now, secretKey);
  say(seedReport(config.databasePath, counts));
}

function wipe(): void {
  try {
    rmSync(MOCK_DATA_DIR, { recursive: true, force: true });
  } catch {
    refuse(`could not delete ${MOCK_DATA_DIR}. Stop the mock server (npm run dev:mock) first, then run this again.`);
  }
}

function ready(config: Config): void {
  if (!existsSync(config.databasePath)) refuse('there is no mock database yet. Run npm run dev:mock (or mock:reset) first.');
  const db = openDatabase(config.databasePath);
  try {
    say(readyReport(makeLedgerReady(db, { now: Date.now(), capturesDir: capturesDirFor(config.databasePath) })));
  } finally {
    db.close();
  }
}

async function main(): Promise<void> {
  const [argument = 'start', ...rest] = process.argv.slice(2);
  const command = COMMANDS.find((known): known is Command => known === argument);
  if (!command || rest.length > 0) refuse(`unknown command (known: ${COMMANDS.join(', ')})`);
  const config = mockConfig(process.env);

  if (command === 'ready') return ready(config);
  if (command === 'reset' || command === 'fresh') wipe();
  await prepare(config, command === 'fresh');
  if (command === 'start') await serve(config);
}

main().catch((error: unknown) => {
  if (error instanceof MockRefusedError) refuse(error.message);
  const reason = error instanceof Error ? (error.stack ?? error.message) : String(error);
  process.stderr.write(`[mock] failed: ${reason}\n`);
  process.exit(1);
});
