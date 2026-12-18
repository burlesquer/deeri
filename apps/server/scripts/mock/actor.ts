import Fastify from 'fastify';
import { createAssetModule } from '../../src/features/assets/index.js';
import { registerLedgerSettling } from '../../src/features/collections/settler.js';
import type { AuthService } from '../../src/features/auth/service.js';
import { createUserRepository } from '../../src/features/auth/userRepository.js';
import { createTeamRepository } from '../../src/features/teams/repository.js';
import type { VerificationSender } from '../../src/features/verification/sender.js';
import { createWeeklyReportModule } from '../../src/features/weekly-report/index.js';
import type { Db } from '../../src/db/connection.js';

type Method = 'GET' | 'POST' | 'PUT';

/**
 * 목업 자료를 실제 서비스로 쌓는 사람: 정한 시각에, 그 계정으로 요청을 보낸다.
 * 서비스를 거치므로 서명의 내용과 취합의 상태가 앱으로 했을 때와 똑같이 남는다. DM은 보내지 않는다.
 */
export interface MockActor {
  /** 이제부터의 요청은 이 시각에 한 것이 된다. */
  goTo(at: number): void;
  as<T>(loginId: string, method: Method, url: string, body?: object): Promise<T>;
  userIdOf(loginId: string): string;
  close(): Promise<void>;
}

const SILENT_SENDER = {
  send: () => Promise.reject(new Error('the mock seed sends nothing')),
  notify: () => Promise.resolve(),
} as unknown as VerificationSender;

/** secretKey: 서버가 쓸 키. 다르면 여기서 남긴 지난 취합의 엑셀을 서버가 읽지 못한다. */
export async function createMockActor(db: Db, secretKey?: Buffer): Promise<MockActor> {
  let at = 0;
  const clock = (): number => at;
  const users = createUserRepository(db);
  const app = Fastify();
  const options = secretKey ? { secretKey } : {};
  const deps = { db, users, teams: createTeamRepository(db), sender: SILENT_SENDER, clock, log: app.log, options };
  const userIdOf = (loginId: string): string => {
    const row = db.prepare('SELECT id FROM users WHERE login_id_lower = ?').get(loginId.toLowerCase());
    if (!row) throw new Error(`mock account ${loginId} is missing`);
    return String(row['id']);
  };
  // 로그인은 건너뛴다: Authorization 머리글에 사용자 id를 그대로 적는다. 이 앱은 포트를 열지 않는다.
  const auth = {
    authenticate: (userId: string | undefined) => ({ user: users.findById(userId ?? '') }),
  } as unknown as AuthService;
  const assets = createAssetModule(deps);
  // 목업은 언제나 기한을 정해 요청하므로 공휴일을 볼 일이 없다.
  const weeklyReport = createWeeklyReportModule({ ...deps, isHoliday: () => false });
  registerLedgerSettling(app, [assets.settleLedgers, weeklyReport.settleLedgers]);
  assets.registerRoutes(app, auth);
  weeklyReport.registerRoutes(app, auth);
  await app.ready();

  return {
    goTo: (next) => {
      at = next;
    },
    async as<T>(loginId: string, method: Method, url: string, body?: object): Promise<T> {
      const response = await app.inject({
        method,
        url,
        headers: { authorization: userIdOf(loginId) },
        ...(body === undefined ? {} : { payload: body }),
      });
      if (response.statusCode !== 200) throw new Error(`mock seed: ${loginId} ${method} ${url} -> ${response.body}`);
      return (response.json() as { data: T }).data;
    },
    userIdOf,
    close: () => app.close(),
  };
}
