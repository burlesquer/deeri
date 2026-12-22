import type { SignalTopic } from '@deeri/shared';

/** 누구에게 알릴지: 요청한 사람의 팀원들, 또는 붙어 있는 모두 */
export type SignalAudience = 'team' | 'all';

export interface SignalRule {
  topic: SignalTopic;
  audience: SignalAudience;
}

/**
 * 주소의 앞부분으로 정한다. 성기게 알린다: 받은 앱은 자기 요약을 다시 받을 뿐이라, 상관없는 사람에게 가도 틀린 것이 보이지 않는다.
 * - 팀 안의 일(게시판, 일정, 주차, 취합)은 요청한 사람의 팀원에게.
 * - 팀 가입·승인은 요청한 사람이 아직 그 팀이 아니고, 운영자의 공지·답글은 팀과 상관없으므로 모두에게.
 */
const RULES: readonly (readonly [prefix: string, rule: SignalRule])[] = [
  ['/board/', { topic: 'team-space', audience: 'team' }],
  ['/schedule', { topic: 'team-space', audience: 'team' }],
  ['/parking/', { topic: 'parking', audience: 'team' }],
  ['/weekly-report/', { topic: 'weekly-report', audience: 'team' }],
  ['/assets/', { topic: 'assets', audience: 'team' }],
  ['/welfare/', { topic: 'welfare', audience: 'team' }],
  ['/teams/', { topic: 'team', audience: 'all' }],
  ['/operator/notices', { topic: 'support', audience: 'all' }],
  ['/operator/feedback', { topic: 'support', audience: 'all' }],
  // 새 의견과 그 답글은 운영자의 받은 의견 수를 바꾼다. 운영자가 누구인지는 여기서 모르므로 모두에게.
  ['/feedback', { topic: 'support', audience: 'all' }],
];

/** 자기에게만 보이는 것을 바꾸는 요청: 봤다는 표시, 이 PC가 올리는 계정 상태. 남에게 알릴 것이 없다. */
const QUIET = [/\/seen$/, /\/ack$/, /^\/(parking|welfare)\/account(\/|$)/, /^\/welfare\/collect\//];

/** 무언가를 바꾼 요청이 어떤 신호를 내는지. 읽기만 하는 요청과 목록에 없는 주소는 null. (순수 계산) */
export function signalRuleOf(method: string, url: string): SignalRule | null {
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return null;
  const path = url.split('?')[0] ?? '';
  if (QUIET.some((pattern) => pattern.test(path))) return null;
  return RULES.find(([prefix]) => path.startsWith(prefix))?.[1] ?? null;
}
