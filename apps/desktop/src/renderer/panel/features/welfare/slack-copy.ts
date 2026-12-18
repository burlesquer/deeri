import { WELFARE_DEFAULT_BOT_NAME } from '@deeri/shared';
import { SLACK_DEFAULT_BOT_NOTE, slackErrorWarning } from './labels';

/**
 * 토큰 관리 화면의 문구 가운데, 그 봇으로 무엇을 보내는지에 따라 달라지는 것들. (순수 계산)
 * 복리후생비는 "알림", 팀 자산은 "취합 알림", 주간보고서는 "제출 알림"을 보낸다. 나머지 문구(labels.ts)는 같다.
 */
export interface SlackCopy {
  /** 화면 낭독기에 읽어 줄 목록 이름 */
  listLabel: string;
  /** 기본 봇을 쓰는 동안의 안내 */
  defaultBotNote: string;
  /** 기본 봇으로 되돌리기 확인 창의 문구 */
  clearConfirm: string;
  /** 팀 봇으로 보내다 실패했을 때의 경고 */
  errorWarning: (lastError: string) => string;
}

const clearConfirm = (subject: string): string =>
  `팀 봇 토큰을 지우고 기본 봇(${WELFARE_DEFAULT_BOT_NAME})으로 ${subject}을 보낼까요?\n다시 팀 봇을 쓰려면 토큰을 새로 등록해야 합니다.`;

/** 복리후생비: 알림 */
export const WELFARE_SLACK_COPY: SlackCopy = {
  listLabel: '알림 채널',
  defaultBotNote: SLACK_DEFAULT_BOT_NOTE,
  clearConfirm: clearConfirm('알림'),
  errorWarning: slackErrorWarning,
};

/** 팀 자산: 취합 알림. 토큰은 복후비와 따로 저장된다. */
export const ASSET_SLACK_COPY: SlackCopy = {
  listLabel: '취합 알림 채널',
  defaultBotNote: '팀 봇을 등록하면 그 봇 이름으로 취합 알림이 갑니다. 복후비 토큰과 따로 저장됩니다.',
  clearConfirm: clearConfirm('취합 알림'),
  errorWarning: (lastError) => `이 봇으로 취합 알림을 보내지 못했습니다: ${lastError}; 재인증해 주세요.`,
};

/** 주간보고서: 제출 알림. 토큰은 복후비·자산과 따로 저장된다. */
export const WEEKLY_REPORT_SLACK_COPY: SlackCopy = {
  listLabel: '제출 알림 채널',
  defaultBotNote: '팀 봇을 등록하면 그 봇 이름으로 제출 알림이 갑니다. 복후비·자산 토큰과 따로 저장됩니다.',
  clearConfirm: clearConfirm('제출 알림'),
  errorWarning: (lastError) => `이 봇으로 제출 알림을 보내지 못했습니다: ${lastError}; 재인증해 주세요.`,
};
