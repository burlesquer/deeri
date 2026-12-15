/**
 * 목업(테스트용) 환경의 내용. 서버(src/)는 이 파일을 알지 못한다.
 * 여기 적힌 이름·카드번호·가맹점은 모두 지어낸 것이다.
 */
import type { Character } from '@deeri/shared';

export const MOCK_PASSWORD = 'deeri-mock-1234';
export const MOCK_TEAM = { department: '제품본부', name: '목업팀', monthlyCredit: 300_000 } as const;

/** 지난달 캡처를 어떤 상태로 둘지 */
export type MockCapture = 'unsigned' | 'signed' | 'deemed' | 'none';

export interface MockAccount {
  loginId: string;
  nickname: string;
  /** 이름(실명 자리). 지어낸 이름이다. */
  name: string;
  slackId: string;
  character: Character;
  /** 팀에 속하는지. false면 가입 요청만 보낸 사람 */
  inTeam: boolean;
  /** 우리카드 인증을 마쳤는지. 카드번호는 지어낸 16자리 */
  cardNumber: string | null;
  /** 전월 잔액. null이면 기입 전(장부에서 빠진다) */
  prevBalance: number | null;
  lastMonthCapture: MockCapture;
  /**
   * 지지난달 캡처 (장부에 들어가는 사람만 해당). 그 달은 캡처 없는 사람을 기다리는 기한이 이미 지났다.
   * signed: 서명 완료 / none: 끝내 없음("캡처 없음 (기한 지남)") /
   * late: 기한이 지난 뒤 3시간 전에야 도착(본인은 서명할 수 있고 느낌표가 뜨지만 장부는 막지 않는다)
   */
  olderCapture: 'signed' | 'none' | 'late';
  /** 로그인 실패 3번으로 잠긴 계정 */
  blocked: boolean;
  /** 마지막 수집이 사이트 오류로 실패한 계정 */
  siteError: boolean;
  /** 로그인 안내에 찍는 한 줄 설명 */
  shows: string;
}

const character = (body: number, hat: number, face: number, neck: number): Character => ({ body, hat, face, neck });
const card = (suffix: string): string => `942099990000${suffix}`;

const base = {
  inTeam: true,
  olderCapture: 'signed',
  blocked: false,
  siteError: false,
} as const;

export const MOCK_ADMIN_LOGIN = 'mock_admin';
export const MOCK_GATE_BLOCKER_LOGIN = 'mock_member3';

export const MOCK_ACCOUNTS: readonly MockAccount[] = [
  {
    ...base,
    loginId: MOCK_ADMIN_LOGIN,
    nickname: '목업관리',
    name: '한관리',
    slackId: 'U0MOCK0001',
    character: character(0, 1, 0, 1),
    cardNumber: card('1001'),
    prevBalance: 150_000,
    lastMonthCapture: 'unsigned',
    shows: '운영자 + 팀 관리자 + 복후비 관리자. 지난달 캡처 서명 전(2시간 전 발급), 신규 내역 있음',
  },
  {
    ...base,
    loginId: 'mock_member1',
    nickname: '서명완료',
    name: '오서명',
    slackId: 'U0MOCK0002',
    character: character(1, 0, 1, 0),
    cardNumber: card('1002'),
    prevBalance: 42_000,
    lastMonthCapture: 'signed',
    olderCapture: 'late',
    shows: '지난달 캡처 서명 완료. 지지난달 캡처는 기한 뒤에 늦게 도착(서명 전, 장부는 막지 않음)',
  },
  {
    ...base,
    loginId: 'mock_member2',
    nickname: '서명간주',
    name: '유간주',
    slackId: 'U0MOCK0003',
    character: character(2, 2, 2, 2),
    cardNumber: card('1003'),
    prevBalance: 87_500,
    lastMonthCapture: 'deemed',
    shows: '지난달 캡처를 70시간 전에 받고 서명하지 않음 → 서명 간주',
  },
  {
    ...base,
    loginId: MOCK_GATE_BLOCKER_LOGIN,
    nickname: '캡처없음',
    name: '노캡처',
    slackId: 'U0MOCK0004',
    character: character(0, 2, 1, 0),
    cardNumber: card('1004'),
    prevBalance: 10_000,
    lastMonthCapture: 'none',
    olderCapture: 'none',
    siteError: true,
    shows: '지난달 캡처 없음(기한 전: 장부를 막음), 지지난달도 없음(기한 지남: 막지 않음), 마지막 수집 실패(SITE_ERROR)',
  },
  {
    ...base,
    loginId: 'mock_member4',
    nickname: '잔액미기입',
    name: '공잔액',
    slackId: 'U0MOCK0005',
    character: character(1, 1, 2, 1),
    cardNumber: card('1005'),
    prevBalance: null,
    lastMonthCapture: 'none',
    shows: '인증은 했지만 전월 잔액 미기입 → 사용내역 잠김, 장부에서 빠짐',
  },
  {
    ...base,
    loginId: 'mock_member5',
    nickname: '재인증필요',
    name: '장잠금',
    slackId: 'U0MOCK0006',
    character: character(2, 0, 0, 2),
    cardNumber: card('1006'),
    prevBalance: 63_000,
    lastMonthCapture: 'signed',
    blocked: true,
    shows: '로그인 실패 3번으로 잠김(재인증 필요). 지난달 캡처는 서명 완료',
  },
  {
    ...base,
    loginId: 'mock_member6',
    nickname: '미인증',
    name: '신미인',
    slackId: 'U0MOCK0007',
    character: character(0, 0, 2, 2),
    cardNumber: null,
    prevBalance: null,
    lastMonthCapture: 'none',
    shows: '팀원이지만 우리카드 인증 전',
  },
  {
    ...base,
    inTeam: false,
    loginId: 'mock_requester',
    nickname: '가입대기',
    name: '문대기',
    slackId: 'U0MOCK0008',
    character: character(1, 2, 0, 0),
    cardNumber: null,
    prevBalance: null,
    lastMonthCapture: 'none',
    shows: '목업팀에 가입 요청을 보내고 승인 대기 중',
  },
];

/** 지어낸 가맹점과 업종 */
export const MOCK_MERCHANTS: readonly { name: string; category: string }[] = [
  { name: '든든한식당 본점', category: '일반한식' },
  { name: '모퉁이커피 2호점', category: '커피전문점' },
  { name: '하루편의점 사거리점', category: '편의점' },
  { name: '새벽국수', category: '일반한식' },
  { name: '버거공방', category: '패스트푸드' },
  { name: '종이책방', category: '서적' },
  { name: '달빛베이커리', category: '제과점' },
  { name: '화룡반점', category: '중식' },
  { name: '초록샐러드', category: '일반음식점' },
  { name: '바른약국', category: '약국' },
  { name: '온누리마트', category: '슈퍼마켓' },
  { name: '스시한점', category: '일식' },
];
