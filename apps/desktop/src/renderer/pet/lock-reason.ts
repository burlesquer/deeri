import { NEEDS_ASANA_ACCOUNT_NOTICE, NEEDS_ASANA_REVERIFY_NOTICE } from '../../common/asana-access';
import { NEEDS_MAILPLUG_ACCOUNT_NOTICE, NEEDS_MAILPLUG_REVERIFY_NOTICE } from '../../common/mailplug-access';
import {
  NEEDS_PARKING_ACCOUNT_NOTICE,
  NEEDS_PARKING_REVERIFY_NOTICE,
  PARKING_WAITS_MANAGER_NOTICE,
} from '../../common/parking-access';
import { NEEDS_BALANCE_NOTICE, NEEDS_REVERIFY_NOTICE, NEEDS_VERIFY_NOTICE } from '../../common/welfare-access';

/**
 * 메뉴 칩이 잠긴 이유. 칩의 설명(title, 화면 읽기용 hint)과 캐릭터의 말풍선이 모두 여기서 나온다.
 *   no-team: 팀이 없다 / checking: 복후비 요약을 아직 못 받았다 / not-verified: 우리카드 인증 전 /
 *   blocked: 로그인 3회 실패로 재인증 필요 / balance-missing: 관리자가 내 전월 잔액을 아직 넣지 않았다 /
 *   own-balance-missing: 복후비 관리자 자신의 전월 잔액이 없다 /
 *   asana-checking: 아사나 계정 상태를 아직 못 받았다 / asana-no-account: 아사나 토큰을 등록하지 않았다 /
 *   asana-reverify: 저장한 아사나 토큰이 더는 통하지 않는다 /
 *   mailplug-checking: 메일플러그 계정 상태를 아직 못 받았다 / mailplug-no-account: 이 PC에서 메일플러그에 로그인한 적이 없다 /
 *   mailplug-reverify: 메일플러그 로그인이 풀렸다 /
 *   parking-checking: 주차 요약을 아직 못 받았다 / parking-no-account: (주차 관리자) 아이파킹 계정을 인증하지 않았다 /
 *   parking-reverify: (주차 관리자) 아이파킹 로그인이 풀렸다 / parking-waits-manager: (팀원) 주차 관리자가 계정을 인증하지 않았다 /
 *   no-team-space: 팀이 없어 팀 하위 메뉴의 게시판·일정을 쓸 수 없다(팀원 칩에서 팀을 만들거나 들어간다)
 */
export const LOCK_REASONS = [
  'no-team',
  'checking',
  'not-verified',
  'blocked',
  'balance-missing',
  'own-balance-missing',
  'asana-checking',
  'asana-no-account',
  'asana-reverify',
  'mailplug-checking',
  'mailplug-no-account',
  'mailplug-reverify',
  'parking-checking',
  'parking-no-account',
  'parking-reverify',
  'parking-waits-manager',
  'no-team-space',
] as const;
export type LockReason = (typeof LOCK_REASONS)[number];

export const NEEDS_TEAM_HINT = '팀에 들어가야 쓸 수 있습니다';
/** 요약을 아직 받지 못해 잠금을 풀 수 없을 때 */
export const CHECKING_HINT = '복리후생비 상태를 확인하고 있습니다';
export const ASANA_CHECKING_HINT = '아사나 상태를 확인하고 있습니다';
export const MAILPLUG_CHECKING_HINT = '메일플러그 상태를 확인하고 있습니다';
export const PARKING_CHECKING_HINT = '주차 상태를 확인하고 있습니다';
/** 팀 하위 메뉴의 게시판·일정: 팀원 칩에서 팀을 만들거나 들어가면 열린다. */
export const NEEDS_TEAM_SPACE_HINT = '팀을 먼저 만들거나 들어가야 합니다';

/** 칩의 title과 화면 읽기용 설명. 패널 안의 안내와 같은 격식체다. */
const LOCK_HINTS: Readonly<Record<LockReason, string>> = {
  'no-team': NEEDS_TEAM_HINT,
  checking: CHECKING_HINT,
  'not-verified': NEEDS_VERIFY_NOTICE,
  blocked: NEEDS_REVERIFY_NOTICE,
  'balance-missing': NEEDS_BALANCE_NOTICE,
  'own-balance-missing': NEEDS_BALANCE_NOTICE,
  'asana-checking': ASANA_CHECKING_HINT,
  'asana-no-account': NEEDS_ASANA_ACCOUNT_NOTICE,
  'asana-reverify': NEEDS_ASANA_REVERIFY_NOTICE,
  'mailplug-checking': MAILPLUG_CHECKING_HINT,
  'mailplug-no-account': NEEDS_MAILPLUG_ACCOUNT_NOTICE,
  'mailplug-reverify': NEEDS_MAILPLUG_REVERIFY_NOTICE,
  'parking-checking': PARKING_CHECKING_HINT,
  'parking-no-account': NEEDS_PARKING_ACCOUNT_NOTICE,
  'parking-reverify': NEEDS_PARKING_REVERIFY_NOTICE,
  'parking-waits-manager': PARKING_WAITS_MANAGER_NOTICE,
  'no-team-space': NEEDS_TEAM_SPACE_HINT,
};

export const lockHint = (reason: LockReason): string => LOCK_HINTS[reason];

/** 말풍선 한 줄의 최대 글자 수와 최대 줄 수. 창의 말풍선 자리(PET_BUBBLE_ROOM)가 이 길이에 맞춰져 있다. */
export const BUBBLE_LINE_MAX = 12;
export const BUBBLE_MAX_LINES = 3;

/**
 * 잠긴 칩을 눌렀을 때 캐릭터가 하는 말(해요체). 줄바꿈(\n)은 정해 둔 자리에서만 한다.
 */
export const LOCK_BUBBLE_TEXTS: Readonly<Record<LockReason, string>> = {
  'no-team': '팀에 들어가야\n쓸 수 있어요.',
  'not-verified': '우리카드 계정을\n먼저 인증해 주세요.',
  blocked: '우리카드 재인증이\n필요해요.',
  'balance-missing': '복후비 관리자가\n전월 잔액을 입력하면\n쓸 수 있어요.',
  'own-balance-missing': '내 전월 잔액을\n먼저 입력해 주세요.',
  checking: '복리후생비 상태를\n확인하고 있어요.',
  'asana-checking': '아사나 상태를\n확인하고 있어요.',
  'asana-no-account': '아사나 계정을\n먼저 등록해 주세요.',
  'asana-reverify': '아사나 재인증이\n필요해요.',
  'mailplug-checking': '메일플러그 상태를\n확인하고 있어요.',
  'mailplug-no-account': '메일플러그 계정을\n먼저 인증해 주세요.',
  'mailplug-reverify': '메일플러그\n재인증이 필요해요.',
  'parking-checking': '주차 상태를\n확인하고 있어요.',
  'parking-no-account': '주차 계정을\n먼저 인증해 주세요.',
  'parking-reverify': '주차 계정\n재인증이 필요해요.',
  'parking-waits-manager': '주차 관리자가\n계정을 인증하면\n쓸 수 있어요.',
  'no-team-space': '팀을 먼저\n만들거나 들어가\n주세요.',
};

export const bubbleLines = (reason: LockReason): readonly string[] => LOCK_BUBBLE_TEXTS[reason].split('\n');
