import type { WelfareSlackDto } from '@deeri/shared';
import type { Clock } from '../../lib/clock.js';
import { AppError } from '../../lib/errors.js';
import type { UserRecord, UserRepository } from '../auth/userRepository.js';
import type { TeamRepository } from '../teams/repository.js';
import { iso } from './presenter.js';
import type { SecretBox } from './secretBox.js';
import type { TeamSlackRecord, TeamSlackRepository } from './slackRepository.js';
import type { SlackTokenFailure, SlackTokenVerifier } from './slackVerifier.js';

const TOKEN_TAIL_LENGTH = 4;

const FAILURE_MESSAGES: Readonly<Record<SlackTokenFailure, string>> = {
  INVALID_TOKEN: 'Slack 봇 토큰이 유효하지 않습니다. 토큰을 다시 확인해 주세요.',
  MISSING_SCOPE: '이 봇에는 chat:write 권한이 없습니다. 슬랙 앱 설정에서 권한을 추가한 뒤 다시 설치해 주세요.',
  DM_FAILED:
    '이 봇으로 DM을 보낼 수 없습니다. 봇이 같은 워크스페이스에 설치되어 있는지, 차단되지 않았는지 확인해 주세요.',
  UNREACHABLE: 'Slack에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.',
};

/**
 * 팀 전용 슬랙 봇 토큰 관리. 토큰 원문은 어디로도 돌려주지 않는다.
 * 복리후생비(복후비 관리자)와 팀 자산(자산 관리자)이 같은 규칙으로 쓰되, 저장소와 암호화 범위는 각자 따로 넘긴다.
 */
export interface TeamSlackService {
  describe(manager: UserRecord): WelfareSlackDto;
  /** 슬랙에 실제로 확인(auth.test, chat:write, 시험 DM)한 뒤에만 저장한다. 실패하면 기존 설정은 그대로다. */
  register(manager: UserRecord, botToken: string): Promise<WelfareSlackDto>;
  remove(manager: UserRecord): WelfareSlackDto;
}
export type WelfareSlackService = TeamSlackService;

interface Deps {
  /** 이 봇을 관리할 수 있는 사람이면 그 팀 아이디를 돌려주고, 아니면 던진다(NOT_IN_TEAM, FORBIDDEN 등). */
  managerTeamId(user: UserRecord): string;
  /** 확인하는 사이 권한을 잃었을 때 보여 줄 문구 */
  forbiddenMessage: string;
  /** 등록할 때 관리자에게 보내는 시험 DM */
  testMessage(teamName: string): string;
  users: UserRepository;
  teams: TeamRepository;
  slack: TeamSlackRepository;
  secrets: SecretBox;
  verifier: SlackTokenVerifier;
  clock: Clock;
}

export function maskSlackToken(tail: string): string {
  return `xoxb-****-${tail}`;
}

function toDto(record: TeamSlackRecord | null): WelfareSlackDto {
  if (!record) return { mode: 'default', custom: null };
  return {
    mode: 'custom',
    custom: {
      botName: record.botName,
      workspace: record.workspace,
      tokenMasked: maskSlackToken(record.tokenTail),
      verifiedAt: iso(record.verifiedAt),
      lastError: record.lastError,
    },
  };
}

export function createTeamSlackService(deps: Deps): TeamSlackService {
  const { managerTeamId, users, teams, slack, secrets, verifier, clock } = deps;

  return {
    describe(manager) {
      return toDto(slack.find(managerTeamId(manager)));
    },

    async register(manager, botToken) {
      const teamId = managerTeamId(manager);
      const team = teams.findById(teamId);
      if (!team) throw new AppError('NOT_IN_TEAM');
      const check = await verifier.verify(botToken, {
        slackId: manager.slackId,
        text: deps.testMessage(team.name),
      });
      if (!check.ok) throw new AppError('WELFARE_SLACK_TOKEN_INVALID', FAILURE_MESSAGES[check.reason]);
      // 슬랙에 확인하는 사이 관리자가 바뀌었거나 팀을 떠났을 수 있다. 다시 읽어 권한을 확인한다.
      const current = users.findById(manager.id);
      if (!current || managerTeamId(current) !== teamId) {
        throw new AppError('FORBIDDEN', deps.forbiddenMessage);
      }
      slack.save({
        teamId,
        tokenEnc: secrets.encrypt(botToken, teamId),
        tokenTail: botToken.slice(-TOKEN_TAIL_LENGTH),
        botName: check.botName,
        workspace: check.workspace,
        verifiedAt: clock(),
      });
      return toDto(slack.find(teamId));
    },

    remove(manager) {
      const teamId = managerTeamId(manager);
      slack.delete(teamId);
      return toDto(null);
    },
  };
}
