import { z } from 'zod';

/**
 * 서버가 앱에 밀어 주는 신호. "무엇이 바뀌었을 수 있다"만 알린다: 내용은 싣지 않는다.
 * 앱은 신호를 받으면 그 기능의 요약(overview)을 다시 받는다. 놓쳐도 메뉴를 펼칠 때 전부 다시 받으므로 어긋나지 않는다.
 *
 *   GET /signals -> text/event-stream. 한 줄이 신호 하나: `data: {"topic":"team-space"}`
 *     - 로그인한 누구나. 한 사람이 동시에 열 수 있는 연결은 SIGNAL_LIMITS.connectionsPerUser개다(넘으면 가장 오래된 것을 끊는다).
 *     - 서버는 SIGNAL_LIMITS.lifetimeMs가 지나면 연결을 끊는다: 앱이 다시 붙으면서 로그인이 살아 있는지 확인된다.
 *     - 조용한 동안에는 SIGNAL_LIMITS.heartbeatMs마다 주석 줄(`: ping`)을 보낸다.
 */
export const SIGNAL_TOPICS = ['team-space', 'support', 'parking', 'team', 'weekly-report', 'assets', 'welfare', 'asana'] as const;
export type SignalTopic = (typeof SIGNAL_TOPICS)[number];

export const SIGNAL_LIMITS = {
  connectionsPerUser: 3,
  lifetimeMs: 60 * 60 * 1000,
  heartbeatMs: 25 * 1000,
} as const;

export const signalSchema = z.object({ topic: z.enum(SIGNAL_TOPICS) });
export type SignalDto = z.infer<typeof signalSchema>;
