/**
 * 개발 전용 시드 데이터. 서버는 이 스크립트를 불러오지 않는다.
 *
 *   npm run seed -w @deeri/server            # 넣기 (여러 번 실행해도 같다)
 *   npm run seed:clear -w @deeri/server      # 시드 계정과 그에 딸린 것만 지우기
 *   ... -- --force-local                     # .env에 SLACK_BOT_TOKEN이 있는 내 PC에서 실행할 때
 *
 * 운영(NODE_ENV=production)이나 루프백이 아닌 HOST에서는 어떤 옵션으로도 실행되지 않는다.
 * Slack은 호출하지 않는다. DB를 만들거나 마이그레이션하지도 않는다(서버를 한 번 띄운 뒤 실행).
 */
import { existsSync } from 'node:fs';
import { openDatabase } from '../src/db/connection.js';
import { hashPassword } from '../src/lib/crypto.js';
import { clearSeed } from './seed/clear.js';
import { checkEnvironment, databaseProblem } from './seed/guards.js';
import { SEED_PASSWORD } from './seed/plan.js';
import { clearReport, seedReport } from './seed/report.js';
import { seedDatabase, SeedCollisionError } from './seed/seed.js';

const ENV_FILE = '.env';
const FLAGS = ['--clear', '--force-local'] as const;

function refuse(reason: string): never {
  process.stderr.write(`[seed] refused: ${reason}\n`);
  process.exit(1);
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const unknown = args.filter((arg) => !(FLAGS as readonly string[]).includes(arg));
  if (unknown.length > 0) refuse(`unknown option ${unknown.join(' ')} (known: ${FLAGS.join(', ')})`);

  // 서버와 같은 방식으로 .env를 읽는다(이미 설정된 환경 변수가 우선한다).
  if (existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE);
  const environment = checkEnvironment(process.env, { forceLocal: args.includes('--force-local') });
  if (!environment.allowed) refuse(environment.reason);
  const { databasePath } = environment;
  const problem = databaseProblem(databasePath);
  if (problem !== null) refuse(problem);

  const db = openDatabase(databasePath);
  try {
    if (args.includes('--clear')) {
      process.stdout.write(`${clearReport(databasePath, clearSeed(db))}\n`);
      return;
    }
    const passwordHash = await hashPassword(SEED_PASSWORD);
    const counts = seedDatabase(db, { now: Date.now(), passwordHash });
    process.stdout.write(`${seedReport(databasePath, counts)}\n`);
  } catch (error) {
    if (error instanceof SeedCollisionError) refuse(error.message);
    throw error;
  } finally {
    db.close();
  }
}

main().catch((error: unknown) => {
  const reason = error instanceof Error ? (error.stack ?? error.message) : String(error);
  process.stderr.write(`[seed] failed: ${reason}\n`);
  process.exit(1);
});
