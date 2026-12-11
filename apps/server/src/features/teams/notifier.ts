import type { SenderLogger, VerificationSender } from '../verification/sender.js';

export interface NotifierLogger extends SenderLogger {
  warn(fields: object, message: string): void;
}

/** 팀 관련 알림 DM. 보내지 못해도 요청 처리에는 영향을 주지 않는다. */
export interface Notifier {
  /** 기다리지 않고 바로 돌아온다. 절대 던지지 않는다. */
  notify(slackId: string, text: string): void;
}

export function createNotifier(sender: VerificationSender, log: NotifierLogger): Notifier {
  // 본문에는 이름·팀 이름이 들어가므로 실패 로그에는 남기지 않는다.
  const reportFailure = (slackId: string, error: unknown): void => {
    const reason = error instanceof Error ? error.message : String(error);
    log.warn({ slackId, reason }, 'failed to send team notification');
  };

  return {
    notify(slackId, text) {
      try {
        sender.notify(slackId, text, log).catch((error: unknown) => reportFailure(slackId, error));
      } catch (error) {
        reportFailure(slackId, error);
      }
    },
  };
}
