import { holidaysQuerySchema } from '@deeri/shared';
import type { FastifyInstance } from 'fastify';
import { ok } from '../../lib/envelope.js';
import { limited, RATE_LIMITS } from '../../lib/rateLimits.js';
import { parseInput } from '../../lib/validate.js';
import type { AuthService } from '../auth/service.js';
import type { HolidayService } from './service.js';

export function registerHolidayRoutes(app: FastifyInstance, holidays: HolidayService, auth: AuthService): void {
  // 팀이 없어도 달력은 본다(메일플러그 휴가 현황). 로그인만 확인한다.
  app.get('/holidays', limited(RATE_LIMITS.holidayRead), async (request) => {
    auth.authenticate(request.headers.authorization);
    return ok(holidays.year(parseInput(holidaysQuerySchema, request.query).year));
  });
}
