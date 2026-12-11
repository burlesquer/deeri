import { SlackApiError, type SenderLogger, type VerificationSender } from '../verification/sender.js';
import type { SecretBox } from './secretBox.js';
import type { TeamSlackRecord, TeamSlackRepository } from './slackRepository.js';

/** 이 오류로 실패했다면 팀이 등록한 토큰을 더는 쓸 수 없다는 뜻이다. 관리자 화면에 보여 준다. */
const AUTH_ERRORS: readonly string[] = [
  'invalid_auth',
  'token_revoked',
  'account_inactive',
  'missing_scope',
  'not_authed',
];
const UNREADABLE_TOKEN = 'token_unreadable';

export interface MessengerLogger extends SenderLogger {
  warn(fields: object, message: string): void;
}

/** 토큰으로 슬랙 발신기를 만든다. 테스트에서는 가짜로 바꾼다. */
export type SlackSenderFactory = (token: string) => Pick<VerificationSender, 'notify'>;

/**
 * 팀 기능의 DM(복리후생비: 브리핑·신규 내역·캡처 안내 / 팀 자산: 취합 요청·수정 요청)을 보낸다.
 * 팀이 봇 토큰을 등록했으면 그 봇으로, 아니면 서버 기본 봇으로 보낸다.
 * 팀 봇으로 보내다 실패해도 기본 봇으로 대신 보내지 않는다(팀이 고른 봇이 아닌 곳에서 알림이 오면 안 된다).
 */
export interface TeamMessenger {
  /** 기다리지 않고 바로 돌아온다. 절대 던지지 않는다. */
  send(teamId: string, slackId: string, text: string): void;
}

interface Deps {
  slack: TeamSlackRepository;
  secrets: SecretBox;
  defaultSender: Pick<VerificationSender, 'notify'>;
  senderFor: SlackSenderFactory;
  log: MessengerLogger;
  /** 실패 로그에 남길 기능 이름. 기본은 welfare */
  feature?: string;
}

export function createTeamMessenger(deps: Deps): TeamMessenger {
  const { slack, secrets, defaultSender, senderFor, log } = deps;
  const feature = deps.feature ?? 'welfare';

  // 본문에는 금액과 가맹점이 들어 있으므로 실패 로그에는 남기지 않는다.
  const reasonOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

  const sendDefault = async (slackId: string, text: string): Promise<void> => {
    try {
      await defaultSender.notify(slackId, text, log);
    } catch (error) {
      log.warn({ slackId, reason: reasonOf(error) }, `failed to send ${feature} notification`);
    }
  };

  const sendCustom = async (custom: TeamSlackRecord, slackId: string, text: string): Promise<void> => {
    const { teamId, tokenEnc } = custom;
    const failed = (reason: string, shownToManager: boolean): void => {
      if (shownToManager) slack.setLastError(teamId, tokenEnc, reason);
      log.warn({ teamId, slackId, reason }, `failed to send ${feature} notification with the team bot`);
    };
    let token: string;
    try {
      token = secrets.decrypt(tokenEnc, teamId);
    } catch {
      failed(UNREADABLE_TOKEN, true);
      return;
    }
    try {
      await senderFor(token).notify(slackId, text, log);
      slack.setLastError(teamId, tokenEnc, null);
    } catch (error) {
      if (error instanceof SlackApiError) failed(error.code, AUTH_ERRORS.includes(error.code));
      else failed(reasonOf(error), false);
    }
  };

  return {
    send(teamId, slackId, text) {
      // 토큰을 읽거나 결과를 적다가 DB가 실패해도 알림 때문에 요청이 깨지면 안 된다.
      const giveUp = (error: unknown): void =>
        log.warn({ teamId, slackId, reason: reasonOf(error) }, `failed to send ${feature} notification`);
      try {
        const custom = slack.find(teamId);
        (custom ? sendCustom(custom, slackId, text) : sendDefault(slackId, text)).catch(giveUp);
      } catch (error) {
        giveUp(error);
      }
    },
  };
}
