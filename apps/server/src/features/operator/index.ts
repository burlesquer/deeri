import type { FastifyInstance } from 'fastify';
import type { Db } from '../../db/connection.js';
import type { Clock } from '../../lib/clock.js';
import type { AuthService } from '../auth/service.js';
import { createUserRepository } from '../auth/userRepository.js';
import { createFeedbackRepository } from '../feedback/repository.js';
import { registerFeedbackRoutes } from '../feedback/routes.js';
import { createFeedbackSendLimiter } from '../feedback/sendLimiter.js';
import { createFeedbackService } from '../feedback/service.js';
import { createNoticeRepository } from '../notices/repository.js';
import { registerNoticeRoutes } from '../notices/routes.js';
import { createNoticeService } from '../notices/service.js';
import type { OperatorAccess } from './access.js';
import { createClientVersionRepository, registerClientReportHook } from './clientReport.js';
import { createOperatorLog } from './log.js';
import { registerOperatorRoutes } from './routes.js';
import { createOperatorStatusRepository } from './statusRepository.js';
import { createOperatorStatusService } from './statusService.js';

interface Deps {
  db: Db;
  access: OperatorAccess;
  clock: Clock;
}

/** 공지 · 의견 · 운영 화면 (계약은 @deeri/shared의 operator.ts) */
export interface OperatorModule {
  registerRoutes(app: FastifyInstance, auth: AuthService): void;
}

export function createOperatorModule({ db, access, clock }: Deps): OperatorModule {
  const log = createOperatorLog(db);
  const notices = createNoticeService({ db, notices: createNoticeRepository(db), log, clock });
  // 의견은 앱 안에서만 알린다(느낌표와 「새 답글」 표시). Slack으로는 보내지 않는다.
  const feedback = createFeedbackService({
    db,
    feedback: createFeedbackRepository(db),
    limiter: createFeedbackSendLimiter(clock),
    log,
    clock,
  });
  const status = createOperatorStatusService(createOperatorStatusRepository(db), createUserRepository(db), clock);
  const versions = createClientVersionRepository(db);

  return {
    registerRoutes(app, auth) {
      registerClientReportHook(app, { auth, versions, clock });
      registerNoticeRoutes(app, notices, auth);
      registerFeedbackRoutes(app, { feedback, notices }, auth);
      registerOperatorRoutes(app, { access, notices, feedback, status }, auth);
    },
  };
}
