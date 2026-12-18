import { describe, expect, it } from 'vitest';
import { ASSET_SLACK_COPY, WEEKLY_REPORT_SLACK_COPY, WELFARE_SLACK_COPY } from './slack-copy';

describe('slack copy', () => {
  it('keeps the welfare wording about alarms', () => {
    expect(WELFARE_SLACK_COPY.defaultBotNote).toBe('팀 봇을 등록하면 그 봇 이름으로 알림이 갑니다.');
    expect(WELFARE_SLACK_COPY.clearConfirm).toBe(
      '팀 봇 토큰을 지우고 기본 봇(TMT 봇)으로 알림을 보낼까요?\n다시 팀 봇을 쓰려면 토큰을 새로 등록해야 합니다.',
    );
    expect(WELFARE_SLACK_COPY.errorWarning('token_revoked')).toBe(
      '이 봇으로 알림을 보내지 못했습니다: token_revoked; 재인증해 주세요.',
    );
  });

  it('talks about the reminder for weekly reports', () => {
    expect(WEEKLY_REPORT_SLACK_COPY.defaultBotNote).toBe(
      '팀 봇을 등록하면 그 봇 이름으로 제출 알림이 갑니다. 복후비·자산 토큰과 따로 저장됩니다.',
    );
    expect(WEEKLY_REPORT_SLACK_COPY.clearConfirm).toContain('기본 봇(TMT 봇)으로 제출 알림을 보낼까요?');
    expect(WEEKLY_REPORT_SLACK_COPY.errorWarning('token_revoked')).toBe(
      '이 봇으로 제출 알림을 보내지 못했습니다: token_revoked; 재인증해 주세요.',
    );
  });

  it('talks about the collection notice for team assets', () => {
    expect(ASSET_SLACK_COPY.defaultBotNote).toBe(
      '팀 봇을 등록하면 그 봇 이름으로 취합 알림이 갑니다. 복후비 토큰과 따로 저장됩니다.',
    );
    expect(ASSET_SLACK_COPY.clearConfirm).toContain('기본 봇(TMT 봇)으로 취합 알림을 보낼까요?');
    expect(ASSET_SLACK_COPY.errorWarning('token_revoked')).toBe(
      '이 봇으로 취합 알림을 보내지 못했습니다: token_revoked; 재인증해 주세요.',
    );
  });
});
