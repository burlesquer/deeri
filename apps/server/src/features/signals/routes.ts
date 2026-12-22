import { SIGNAL_LIMITS, type SignalDto, type SignalTopic } from '@deeri/shared';
import type { FastifyInstance } from 'fastify';
import { limited, RATE_LIMITS } from '../../lib/rateLimits.js';
import type { AuthService } from '../auth/service.js';
import type { UserRepository } from '../auth/userRepository.js';
import type { SignalHub } from './hub.js';
import { signalRuleOf } from './topics.js';

const SUCCESS_BELOW = 400;

interface Deps {
  hub: SignalHub;
  auth: AuthService;
  users: Pick<UserRepository, 'listByTeam'>;
}

const line = (topic: SignalTopic): string => {
  const signal: SignalDto = { topic };
  return `data: ${JSON.stringify(signal)}\n\n`;
};

/** GET /signals (계약은 @deeri/shared의 signals.ts) */
function registerStream(app: FastifyInstance, { hub, auth }: Deps): void {
  app.get('/signals', { ...limited(RATE_LIMITS.signals), logLevel: 'warn' }, (request, reply) => {
    const { user } = auth.authenticate(request.headers.authorization);
    reply.hijack();
    const stream = reply.raw;
    stream.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      // 프록시가 모아 두지 않고 바로 흘려보내게 한다.
      'x-accel-buffering': 'no',
    });
    stream.write(': connected\n\n');

    /** 끝낸 연결에는 쓰지 않는다: 끝낸 뒤의 쓰기는 오류가 되어 서버를 흔든다. */
    const write = (text: string): void => {
      if (!stream.writableEnded && !stream.destroyed) stream.write(text);
    };
    let unsubscribe: () => void = () => undefined;
    const heartbeat = setInterval(() => write(': ping\n\n'), SIGNAL_LIMITS.heartbeatMs);
    /** 여러 번 불러도 된다. 먼저 구독과 타이머를 걷고 나서 연결을 끝낸다. */
    const finish = (): void => {
      clearInterval(heartbeat);
      clearTimeout(lifetime);
      unsubscribe();
      if (!stream.writableEnded && !stream.destroyed) stream.end();
    };
    const lifetime = setTimeout(finish, SIGNAL_LIMITS.lifetimeMs);
    unsubscribe = hub.subscribe(user.id, { listener: (topic) => write(line(topic)), close: finish });
    stream.on('close', finish);
    // 상대가 사라진 연결에 쓰다 난 오류: 걷어 내기만 한다.
    stream.on('error', finish);
  });
}

/**
 * 무언가를 바꾼 요청이 성공하면 신호를 낸다. 기능마다 따로 부르지 않고 응답이 나간 뒤 한 곳에서 한다:
 * 신호를 내다 실패해도 이미 끝난 요청에는 영향이 없다.
 */
function registerEmitter(app: FastifyInstance, { hub, auth, users }: Deps): void {
  app.addHook('onResponse', async (request, reply) => {
    if (reply.statusCode >= SUCCESS_BELOW || hub.size() === 0) return;
    const rule = signalRuleOf(request.method, request.url);
    if (!rule) return;
    if (rule.audience === 'all') return hub.toAll(rule.topic);
    try {
      const { user } = auth.authenticate(request.headers.authorization);
      const teamId = user.membership?.teamId ?? null;
      if (teamId) hub.toUsers(users.listByTeam(teamId).map((member) => member.id), rule.topic);
    } catch {
      // 그사이 로그아웃했거나 계정이 지워졌다: 알릴 팀을 알 수 없다. 받을 사람은 메뉴를 펼칠 때 다시 받는다.
    }
  });
}

export function registerSignalRoutes(app: FastifyInstance, deps: Deps): void {
  registerEmitter(app, deps);
  registerStream(app, deps);
  // 열린 연결이 남아 있으면 서버가 내려가지 못한다: 닫기 전에 먼저 끊는다.
  app.addHook('preClose', async () => deps.hub.closeAll());
}
