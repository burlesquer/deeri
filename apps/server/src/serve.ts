import { buildServer } from './app.js';
import type { Config } from './config.js';
import { openDatabase } from './db/connection.js';
import { migrate } from './db/migrate.js';
import type { Clock } from './lib/clock.js';
import { startAutoScheduler } from './features/collections/autoScheduler.js';
import { startHolidayScheduler } from './features/holidays/scheduler.js';
import { createSender } from './features/verification/sender.js';
import { startWelfareScheduler } from './features/welfare/scheduler.js';
import { capturesDirFor, resolveWelfareKey } from './features/welfare/welfareKey.js';

const SHUTDOWN_SIGNALS = ['SIGINT', 'SIGTERM'] as const;

export interface ServeOptions {
  /** 서버가 쓰는 시계. 생략하면 실제 시각 */
  clock?: Clock;
}

/** 설정대로 DB를 열고(마이그레이션 포함) 서버를 띄운다. */
export async function serve(config: Config, options: ServeOptions = {}): Promise<void> {
  // 로거가 만들어지기 전에 남겨야 하는 경고
  const earlyWarnings: string[] = [];
  const secretKey = resolveWelfareKey(config, (message) => earlyWarnings.push(message));

  const db = openDatabase(config.databasePath);
  migrate(db);

  const { app, welfare, holidays, autoCollections } = await buildServer({
    db,
    sender: createSender(config),
    trustProxy: config.trustProxy,
    ...(options.clock ? { clock: options.clock } : {}),
    welfare: { capturesDir: capturesDirFor(config.databasePath), secretKey },
    ...(config.holidayApiKey ? { holidays: { apiKey: config.holidayApiKey } } : {}),
    ...(config.operatorLoginId ? { operatorLoginId: config.operatorLoginId } : {}),
  });
  for (const message of earlyWarnings) app.log.warn(message);
  if (config.devSenderEnabled) {
    app.log.warn('ALLOW_DEV_SENDER=1: verification codes are logged and returned as devCode');
  }
  const scheduler = startWelfareScheduler(welfare.jobs, app.log);
  // 키가 없으면 refresh가 아무것도 하지 않는다. 기다리지 않으므로 받아 오지 못해도 서버는 뜬다.
  const holidayScheduler = startHolidayScheduler(holidays, app.log);
  const autoScheduler = startAutoScheduler(autoCollections, app.log);

  const shutdown = async (signal: string): Promise<void> => {
    app.log.info({ signal }, 'shutting down');
    scheduler.stop();
    holidayScheduler.stop();
    autoScheduler.stop();
    await app.close();
    db.close();
  };
  for (const signal of SHUTDOWN_SIGNALS) {
    process.once(signal, () => {
      shutdown(signal).catch((error: unknown) => {
        app.log.error({ err: error }, 'shutdown failed');
        process.exitCode = 1;
      });
    });
  }

  await app.listen({ port: config.port, host: config.host });
}
