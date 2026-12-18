const pad = (value: number): string => String(value).padStart(2, '0');

/** ISO 시각을 "2026.12.08" 모양으로. 해석할 수 없으면 "-". */
export function formatJoinedDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '-';
  return `${date.getFullYear()}.${pad(date.getMonth() + 1)}.${pad(date.getDate())}`;
}

/** 가입 요청을 기다리는 화면의 제목. teamName은 `부서명 · 팀명`(teamLabel)이다. */
export const pendingJoinTitle = (teamName: string): string => `${teamName} 팀의 승인을 기다리는 중입니다`;

/** 확인 창 문구 */
export const transferConfirmMessage = (nickname: string): string =>
  `${nickname}님에게 관리자를 넘길까요? 넘긴 뒤에는 되돌릴 수 없습니다.`;

export const ADMIN_ROLE_LABEL = '관리자';
export const WELFARE_ROLE_LABEL = '복후비 관리자';
export const ASSET_ROLE_LABEL = '자산 관리자';
export const PARKING_ROLE_LABEL = '주차 관리자';
export const REPORT_ROLE_LABEL = '주간보고서 관리자';

/**
 * 팀원 줄에 완장 배지 뒤로 붙이는 역할 이름. 완장과 같은 순서로 잇는다: "관리자, 복후비 관리자, 자산 관리자, 주차 관리자, 주간보고서 관리자".
 * 맡은 것이 없으면 null
 */
export function memberRoleLabel(member: {
  role: 'admin' | 'member';
  welfareManager: boolean;
  assetManager: boolean;
  parkingManager: boolean;
  weeklyReportManager: boolean;
}): string | null {
  const roles = [
    ...(member.role === 'admin' ? [ADMIN_ROLE_LABEL] : []),
    ...(member.welfareManager ? [WELFARE_ROLE_LABEL] : []),
    ...(member.assetManager ? [ASSET_ROLE_LABEL] : []),
    ...(member.parkingManager ? [PARKING_ROLE_LABEL] : []),
    ...(member.weeklyReportManager ? [REPORT_ROLE_LABEL] : []),
  ];
  return roles.length > 0 ? roles.join(', ') : null;
}

/** 한 사람만 맡는 역할을 지정할 때의 확인 문구. current는 지금 맡고 있는 사람의 닉네임(없으면 null). */
function assignConfirmMessage(roleLabel: string, nickname: string, current: string | null): string {
  const ask = `${nickname}님을 ${roleLabel}로 지정할까요?`;
  return current ? `${ask}\n지금 맡고 있는 ${current}님은 ${roleLabel}에서 내려옵니다.` : ask;
}

/** 복후비 관리자 지정 확인 창 문구 */
export const welfareAssignConfirmMessage = (nickname: string, current: string | null): string =>
  assignConfirmMessage(WELFARE_ROLE_LABEL, nickname, current);

/** 자산 관리자 지정 확인 창 문구 */
export const assetAssignConfirmMessage = (nickname: string, current: string | null): string =>
  assignConfirmMessage(ASSET_ROLE_LABEL, nickname, current);

/** 주차 관리자 지정 확인 창 문구 */
export const parkingAssignConfirmMessage = (nickname: string, current: string | null): string =>
  assignConfirmMessage(PARKING_ROLE_LABEL, nickname, current);

/** 주간보고서 관리자 지정 확인 창 문구 */
export const reportAssignConfirmMessage = (nickname: string, current: string | null): string =>
  assignConfirmMessage(REPORT_ROLE_LABEL, nickname, current);

/** 팀원 목록의 둘째 줄에 완장 배지와 짝지어 쓰는 짧은 역할 이름 (완장과 같은 순서) */
export const SHORT_ROLE_LABELS = {
  admin: '관리자',
  welfare: '복후비',
  asset: '자산',
  parking: '주차',
  report: '주간보고',
} as const;
/** 맡은 역할이 없는 팀원의 둘째 줄 */
export const PLAIN_MEMBER_LABEL = '팀원';
