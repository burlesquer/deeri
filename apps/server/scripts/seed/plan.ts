/**
 * 개발 전용 시드 데이터의 내용. 서버(src/)는 이 파일을 알지 못한다.
 * 모든 시드 계정은 Slack ID가 U0SEED####, 로그인 ID가 seed_ 로 시작해서 알아보고 지울 수 있다.
 */
import { CHARACTER_PARTS, type Character } from '@deeri/shared';

export const SEED_PASSWORD = 'deeri-dev-1234';
export const SEED_LOGIN_PREFIX = 'seed_';
const SEED_SLACK_PREFIX = 'U0SEED';
const SEED_SLACK_DIGITS = 4;
/** SQLite에서 시드 계정을 고르는 조건. 두 가지가 모두 맞아야 시드 계정이다. */
export const SEED_USER_SQL = `(slack_id GLOB '${SEED_SLACK_PREFIX}${'[0-9]'.repeat(SEED_SLACK_DIGITS)}' AND login_id_lower LIKE 'seed\\_%' ESCAPE '\\')`;

export interface PlanUser {
  loginId: string;
  /** 팀원에게 보이는 이름. 일부러 여러 명이 같은 닉네임을 쓴다. */
  nickname: string;
  /** 이름(실명). 장부에 찍힌다. */
  name: string;
  slackId: string;
  character: Character;
}

export interface PlanTeam {
  department: string;
  name: string;
  adminLoginId: string;
  /** 관리자를 뺀 멤버 */
  memberLoginIds: string[];
  /** 승인을 기다리는 가입 요청을 보낸 사람 */
  requesterLoginIds: string[];
}

export interface DemoAccount {
  loginId: string;
  nickname: string;
  role: string;
  shows: string;
}

export interface SeedPlan {
  users: PlanUser[];
  teams: PlanTeam[];
}

const DESIGN_TEAM = '디자인팀';
const SOLO_TEAM = '혼자팀';
const DESIGN_EXTRA_MEMBERS = 18;
const EXTRA_REQUESTERS = 6;
/** 이름에 "개발"이 들어가는 팀 9개(검색 2쪽). 마지막 둘은 이름이 같다. 숫자는 멤버 수(관리자 포함). */
const DEV_TEAMS: readonly (readonly [string, number])[] = [
  ['개발1팀', 1],
  ['개발2팀', 2],
  ['백엔드 개발', 3],
  ['프론트 개발', 4],
  ['모바일 개발', 5],
  ['개발 플랫폼', 6],
  ['개발지원', 2],
  ['개발 QA', 3],
  ['개발 QA', 1],
];

export const DEMO_ACCOUNTS: readonly DemoAccount[] = [
  { loginId: 'seed_admin', nickname: '김관리', role: '관리자', shows: `${DESIGN_TEAM}: 멤버 20명, 가입 요청 7건` },
  { loginId: 'seed_member', nickname: '이팀원', role: '팀원', shows: `${DESIGN_TEAM}의 일반 팀원` },
  { loginId: 'seed_solo', nickname: '박혼자', role: '관리자', shows: `${SOLO_TEAM}에 혼자 (나가면 팀 삭제)` },
  { loginId: 'seed_free', nickname: '최자유', role: '팀 없음', shows: '팀도 요청도 없음 ("개발" 검색 2쪽)' },
  { loginId: 'seed_waiting', nickname: '정대기', role: '팀 없음', shows: `${DESIGN_TEAM} 승인 대기 중` },
];

/**
 * 나머지 계정이 돌아가며 쓰는 닉네임. 계정 수보다 훨씬 적어서 같은 팀 안에서도, 가입 요청 목록에서도 겹친다
 * (닉네임은 중복을 허용하고, 사람은 Slack ID로 구분한다는 것을 화면에서 확인하려는 것).
 * 첫 이름은 최대 길이(12자)라 목록에서 줄바꿈·잘림을 볼 수 있다.
 */
export const SHARED_NICKNAMES: readonly string[] = [
  '열두글자닉네임테스트용임',
  '민준',
  '서연',
  '도윤',
  '지우',
  '하준',
  '서윤',
  '예준',
  '하은',
  '시우',
  '지민',
  '주원',
];

const numbered = (prefix: string, count: number, width = 2): string[] =>
  Array.from({ length: count }, (_, i) => `${prefix}${String(i + 1).padStart(width, '0')}`);

/** 324가지 조합을 고르게 돌도록, 조합 수와 서로소인 간격으로 건너뛴다. */
const CHARACTER_STRIDE = 37;
function characterOf(index: number): Character {
  const sizes = {
    body: CHARACTER_PARTS.body.length,
    hat: CHARACTER_PARTS.hat.length,
    face: CHARACTER_PARTS.face.length,
    neck: CHARACTER_PARTS.neck.length,
  };
  const total = sizes.body * sizes.hat * sizes.face * sizes.neck;
  const combo = (index * CHARACTER_STRIDE) % total;
  return {
    body: combo % sizes.body,
    hat: Math.floor(combo / sizes.body) % sizes.hat,
    face: Math.floor(combo / (sizes.body * sizes.hat)) % sizes.face,
    neck: Math.floor(combo / (sizes.body * sizes.hat * sizes.face)) % sizes.neck,
  };
}

/** 검색어 "개발"에 부서명이 걸리지 않게 고른 이름들 (팀 찾기 화면의 쪽 수가 팀명만으로 정해진다). */
const PRODUCT_DEPARTMENT = '제품본부';
const TECH_DEPARTMENT = '기술연구소';
const FAMILY_NAMES = ['김', '이', '박', '최', '정', '강', '조', '윤', '장', '임'];
const GIVEN_NAMES = ['서준', '하윤', '도윤', '지우', '민준', '서연', '예준', '지민', '시우', '수아', '주원'];

/** 시드 계정마다 다른 실명 (성 10 × 이름 11) */
function realNameOf(index: number): string {
  const family = FAMILY_NAMES[index % FAMILY_NAMES.length] ?? '김';
  const given = GIVEN_NAMES[index % GIVEN_NAMES.length] ?? '서준';
  return `${family}${given}`;
}

export function buildPlan(): SeedPlan {
  const designMembers = numbered('seed_design_', DESIGN_EXTRA_MEMBERS);
  const askers = numbered('seed_asker_', EXTRA_REQUESTERS, 1);
  const devLogins = numbered('seed_dev_', DEV_TEAMS.reduce((sum, [, size]) => sum + size, 0));

  let nextDev = 0;
  const devTeams: PlanTeam[] = DEV_TEAMS.map(([name, size]) => {
    const logins = devLogins.slice(nextDev, nextDev + size);
    nextDev += size;
    return {
      department: TECH_DEPARTMENT,
      name,
      adminLoginId: logins[0] ?? '',
      memberLoginIds: logins.slice(1),
      requesterLoginIds: [],
    };
  });

  const loginIds = [
    ...DEMO_ACCOUNTS.map((account) => account.loginId),
    ...designMembers,
    ...askers,
    ...devLogins,
  ];
  return {
    users: loginIds.map((loginId, index) => ({
      loginId,
      nickname:
        DEMO_ACCOUNTS[index]?.nickname ??
        SHARED_NICKNAMES[(index - DEMO_ACCOUNTS.length) % SHARED_NICKNAMES.length] ??
        loginId,
      name: realNameOf(index),
      slackId: `${SEED_SLACK_PREFIX}${String(index + 1).padStart(SEED_SLACK_DIGITS, '0')}`,
      character: characterOf(index),
    })),
    teams: [
      {
        department: PRODUCT_DEPARTMENT,
        name: DESIGN_TEAM,
        adminLoginId: 'seed_admin',
        memberLoginIds: ['seed_member', ...designMembers],
        requesterLoginIds: ['seed_waiting', ...askers],
      },
      { department: PRODUCT_DEPARTMENT, name: SOLO_TEAM, adminLoginId: 'seed_solo', memberLoginIds: [], requesterLoginIds: [] },
      ...devTeams,
    ],
  };
}
