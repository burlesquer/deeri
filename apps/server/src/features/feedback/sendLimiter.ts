import { OPERATOR_LIMITS } from '@deeri/shared';
import { DAY_MS, MINUTE_MS, type Clock } from '../../lib/clock.js';
import { AppError } from '../../lib/errors.js';

const HOUR_MS = 60 * MINUTE_MS;
const HOURLY_MESSAGE = `의견은 한 시간에 ${OPERATOR_LIMITS.feedbackPerHour}개까지 보낼 수 있습니다. 잠시 후 다시 보내 주세요.`;
const DAILY_MESSAGE = `의견은 하루에 ${OPERATOR_LIMITS.feedbackPerDay}개까지 보낼 수 있습니다. 내일 다시 보내 주세요.`;

/**
 * 의견 보내기 한도. 한 사람이 시간당·하루에 보낼 수 있는 글 수(새 의견과 이어 쓰기를 합쳐서)를 메모리에서 센다.
 * 서버를 다시 켜면 센 것이 사라져도 괜찮다: 운영자 한 사람의 의견함이 넘치지 않게 하는 정도면 된다.
 */
export interface FeedbackSendLimiter {
  /** 보내도 되면 한 번 센다. 한도를 넘었으면 RATE_LIMITED */
  spend(userId: string): void;
}

export function createFeedbackSendLimiter(clock: Clock): FeedbackSendLimiter {
  let sentAt: ReadonlyMap<string, readonly number[]> = new Map();

  return {
    spend(userId) {
      const now = clock();
      // 하루가 지난 기록은 버린다: 쓰지 않는 사람의 것이 쌓이지 않는다.
      const fresh = new Map(
        [...sentAt].flatMap(([id, times]): [string, readonly number[]][] => {
          const kept = times.filter((time) => now - time < DAY_MS);
          return kept.length > 0 ? [[id, kept]] : [];
        }),
      );
      sentAt = fresh;
      const mine = fresh.get(userId) ?? [];
      if (mine.length >= OPERATOR_LIMITS.feedbackPerDay) throw new AppError('RATE_LIMITED', DAILY_MESSAGE);
      if (mine.filter((time) => now - time < HOUR_MS).length >= OPERATOR_LIMITS.feedbackPerHour) {
        throw new AppError('RATE_LIMITED', HOURLY_MESSAGE);
      }
      sentAt = new Map([...fresh, [userId, [...mine, now]]]);
    },
  };
}
