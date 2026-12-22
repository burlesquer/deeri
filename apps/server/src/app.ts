import type { SignalTopic } from '@deeri/shared';
import rateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyInstance } from 'fastify';
import type { Db } from './db/connection.js';
import { createAsanaMeetingModule } from './features/asana/index.js';
import { createSignalHub } from './features/signals/hub.js';
import { registerSignalRoutes } from './features/signals/routes.js';
import { registerCharacterSetHook } from './lib/characterSet.js';
import { registerAuthRoutes } from './features/auth/routes.js';
import type { AutoCollection } from './features/collections/autoService.js';
import { registerLedgerSettling } from './features/collections/settler.js';
import { createAssetModule } from './features/assets/index.js';
import { createWeeklyReportModule } from './features/weekly-report/index.js';
import { createTeamSpaceModule } from './features/teamSpace/index.js';
import { createHolidayModule, type HolidayModule, type HolidayOptions } from './features/holidays/index.js';
import { createParkingModule } from './features/parking/index.js';
import { createOperatorAccess } from './features/operator/access.js';
import { createOperatorModule } from './features/operator/index.js';
import { createLoginGuard } from './features/auth/loginGuard.js';
import { createAuthService } from './features/auth/service.js';
import { createSessionRepository } from './features/auth/sessionRepository.js';
import { createUserRepository } from './features/auth/userRepository.js';
import { createAccountService } from './features/me/accountService.js';
import { registerMeRoutes } from './features/me/routes.js';
import { createMeService } from './features/me/service.js';
import { createCodeGuessLimiter } from './features/teams/codeGuessLimiter.js';
import { createJoinRequestRepository } from './features/teams/joinRequestRepository.js';
import { createJoinRequestService } from './features/teams/joinRequestService.js';
import { createNotifier } from './features/teams/notifier.js';
import { createPresenter } from './features/teams/presenter.js';
import { createTeamRepository } from './features/teams/repository.js';
import { registerTeamRoutes } from './features/teams/routes.js';
import { createTeamService } from './features/teams/service.js';
import { createVerificationRepository } from './features/verification/repository.js';
import { registerVerificationRoutes } from './features/verification/routes.js';
import type { VerificationSender } from './features/verification/sender.js';
import { createWelfareModule, type WelfareModule, type WelfareOptions } from './features/welfare/index.js';
import { createVerificationService } from './features/verification/service.js';
import { systemClock, type Clock } from './lib/clock.js';
import { ok } from './lib/envelope.js';
import { registerErrorHandling } from './lib/errorHandler.js';

const BODY_LIMIT_BYTES = 32 * 1024;
/** 요청 하나를 다 받는 데 주는 시간. 본문을 아주 천천히 보내며 연결을 붙잡는 것을 막는다(가장 큰 본문은 캡처 16MB). */
const REQUEST_TIMEOUT_MS = 60_000;
/**
 * 믿는 프록시: 이 컴퓨터와 사설망(Docker 네트워크의 Caddy)에서 온 연결만.
 * X-Forwarded-For에서 이 범위 밖의 가장 가까운 주소를 접속자 주소로 본다. 그 앞의 값은 접속자가 지어낼 수 있다.
 */
const TRUSTED_PROXIES = ['loopback', 'uniquelocal'];

export interface BuildAppOptions {
  /** 마이그레이션이 끝난 DB */
  db: Db;
  sender: VerificationSender;
  clock?: Clock;
  logger?: boolean;
  /** IP 기반 요청 제한. 테스트에서만 끈다. */
  rateLimit?: boolean;
  /** 리버스 프록시 뒤에서 돌 때 true. X-Forwarded-For의 주소를 접속자 주소로 쓴다. */
  trustProxy?: boolean;
  /** 복리후생비: 캡처 폴더, 암호화 키. 생략하면 임시 폴더·임시 키로 돈다. 키와 슬랙 연결 방법은 팀 자산과 주간보고서도 함께 쓴다. */
  welfare?: WelfareOptions;
  /** 쉬는 날: 공공데이터포털 키. 생략하면 날짜가 고정된 공휴일만 내려 준다. */
  holidays?: HolidayOptions;
  /** 운영자의 로그인 아이디. 생략하면 운영자가 없다(운영 화면은 누구에게도 열리지 않는다). */
  operatorLoginId?: string;
}

export interface Server {
  app: FastifyInstance;
  /** 예약 작업. 타이머는 main.ts가 건다. */
  welfare: Pick<WelfareModule, 'jobs'>;
  /** 공휴일 다시 받기. 타이머는 serve.ts가 건다. */
  holidays: Pick<HolidayModule, 'refresh'>;
  /** 자동 취합 요청(복후비·자산·주간보고서). 타이머는 serve.ts가 건다. */
  autoCollections: readonly Pick<AutoCollection, 'runDue'>[];
}

/** 빈 본문 + `content-type: application/json` 요청(예: 로그아웃)을 오류로 보지 않는다. */
function registerJsonParser(app: FastifyInstance): void {
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (_request, body, done) => {
    const raw = String(body);
    if (raw.trim() === '') {
      done(null, undefined);
      return;
    }
    try {
      done(null, JSON.parse(raw));
    } catch {
      done(Object.assign(new Error('Malformed JSON body'), { statusCode: 400 }), undefined);
    }
  });
}

export async function buildApp(options: BuildAppOptions): Promise<FastifyInstance> {
  return (await buildServer(options)).app;
}

export async function buildServer(options: BuildAppOptions): Promise<Server> {
  const { db, sender, clock = systemClock } = options;
  const app = Fastify({
    logger: options.logger === false ? false : { redact: ['req.headers.authorization'] },
    bodyLimit: BODY_LIMIT_BYTES,
    requestTimeout: REQUEST_TIMEOUT_MS,
    trustProxy: options.trustProxy === true ? TRUSTED_PROXIES : false,
  });

  registerJsonParser(app);
  registerErrorHandling(app);
  if (options.rateLimit !== false) {
    await app.register(rateLimit, { global: false });
  }

  const users = createUserRepository(db);
  const signals = createSignalHub();
  /** 요청 없이 서버가 스스로 한 일(자동 취합 요청)을 그 팀에 알린다. */
  const toTeam = (topic: SignalTopic) => (teamId: string): void =>
    signals.toUsers(users.listByTeam(teamId).map((member) => member.id), topic);
  const sessions = createSessionRepository(db);
  const teams = createTeamRepository(db);
  const verification = createVerificationService({
    repo: createVerificationRepository(db),
    users,
    sender,
    clock,
  });
  const joinRequests = createJoinRequestRepository(db);
  const operatorAccess = createOperatorAccess(options.operatorLoginId);
  const presenter = createPresenter({ users, teams, joinRequests, operator: operatorAccess });
  const welfare = createWelfareModule({
    db,
    users,
    teams,
    sender,
    clock,
    log: app.log,
    options: options.welfare ?? {},
    onAutoFired: toTeam('welfare'),
  });
  const { secretKey, slackVerifier, slackSenderFor } = options.welfare ?? {};
  const slackOptions = {
    ...(secretKey ? { secretKey } : {}),
    ...(slackVerifier ? { slackVerifier } : {}),
    ...(slackSenderFor ? { slackSenderFor } : {}),
  };
  const assets = createAssetModule({ db, users, teams, sender, clock, log: app.log, options: slackOptions, onAutoFired: toTeam('assets') });
  const holidays = createHolidayModule({ db, clock, log: app.log, options: options.holidays ?? {} });
  const weeklyReport = createWeeklyReportModule({
    db,
    users,
    teams,
    sender,
    isHoliday: holidays.isHoliday,
    clock,
    log: app.log,
    options: slackOptions,
    onAutoFired: toTeam('weekly-report'),
  });
  const teamSpace = createTeamSpaceModule({ db, clock });
  const parking = createParkingModule({ db, users, teams, clock });
  const teamService = createTeamService({
    db,
    teams,
    users,
    joinRequests,
    presenter,
    welfare: welfare.hooks,
    assets: assets.hooks,
    teamSpace: teamSpace.hooks,
    parking: parking.hooks,
    weeklyReport: weeklyReport.hooks,
    clock,
  });
  const codeGuesses = createCodeGuessLimiter(db, clock);
  const loginGuard = createLoginGuard(db, clock);
  const joinRequestService = createJoinRequestService({
    db,
    users,
    teams,
    joinRequests,
    presenter,
    notifier: createNotifier(sender, app.log),
    codeGuesses,
    clock,
  });
  const auth = createAuthService({
    db,
    users,
    sessions,
    presenter,
    verification,
    loginGuard,
    clock,
  });
  sessions.deleteExpired(clock());
  const operator = createOperatorModule({ db, access: operatorAccess, clock });

  // 옛 앱에는 그 앱이 아는 캐릭터 부품만 내려 준다. 뒤에 등록되는 모든 라우트에 걸리도록 먼저 붙인다.
  registerCharacterSetHook(app);
  // 끝난 취합의 엑셀은 끝났을 때의 내용이어야 한다: 무엇이든 바뀌기 전에 먼저 남긴다.
  const settlers = [welfare.settleLedgers, assets.settleLedgers, weeklyReport.settleLedgers];
  registerLedgerSettling(app, settlers);
  // 무언가 바뀌면 열려 있는 앱에 알린다. 응답 훅이 뒤에 등록되는 모든 라우트에 걸리도록 먼저 붙인다.
  registerSignalRoutes(app, { hub: signals, auth, users });
  // 프록시와 배포 스크립트가 서버가 떴는지 확인하는 주소. 로그인 없이 답하고 로그는 남기지 않는다.
  app.get('/health', { logLevel: 'silent' }, () => ok({ status: 'ok' }));
  // 앱 버전을 읽는 훅이 뒤에 등록되는 모든 라우트에 걸리도록 가장 먼저 붙인다.
  operator.registerRoutes(app, auth);
  registerVerificationRoutes(app, verification);
  registerAuthRoutes(app, auth);
  registerTeamRoutes(app, teamService, joinRequestService, auth);
  const account = createAccountService({
    db,
    users,
    sessions,
    joinRequests,
    teams: teamService,
    verification,
    loginGuard,
    codeGuesses,
    settleLedgers: () => settlers.forEach((settle) => settle()),
  });
  registerMeRoutes(app, createMeService({ users, presenter }), account, auth);
  welfare.registerRoutes(app, auth);
  assets.registerRoutes(app, auth);
  weeklyReport.registerRoutes(app, auth);
  teamSpace.registerRoutes(app, auth);
  parking.registerRoutes(app, auth);
  holidays.registerRoutes(app, auth);
  createAsanaMeetingModule({ db, clock, signal: (userIds) => signals.toUsers(userIds, 'asana') }).registerRoutes(app, auth);

  return { app, welfare, holidays, autoCollections: [welfare.auto, assets.auto, weeklyReport.auto] };
}
