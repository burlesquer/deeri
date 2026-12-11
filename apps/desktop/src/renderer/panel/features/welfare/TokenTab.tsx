import { WELFARE_SLACK_COPY } from './slack-copy';
import { SlackTokenTab, type SlackTokenSource } from './SlackTokenTab';
import { useWelfareLoad, useWelfareRequest } from './welfare-context';

const SOURCE: SlackTokenSource = {
  save: (input) => window.deeri.welfare.setSlackToken(input),
  clear: () => window.deeri.welfare.clearSlackToken(),
};

/** 토큰 관리: 알림을 보내는 봇. 팀 자산 설정의 슬랙 봇 카드와 같은 화면을 쓴다(SlackTokenTab). */
export function TokenTab() {
  const slack = useWelfareLoad(() => window.deeri.welfare.slack());
  return <SlackTokenTab slack={slack} source={SOURCE} copy={WELFARE_SLACK_COPY} useSlackRequest={useWelfareRequest} />;
}
