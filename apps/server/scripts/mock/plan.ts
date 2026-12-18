/**
 * 목업(테스트용) 환경의 내용. 서버(src/)는 이 파일을 알지 못한다.
 * 여기 적힌 이름·카드번호·가맹점은 모두 지어낸 것이다.
 */
import type { Character } from '@deeri/shared';
import type { MockMonths } from './items.js';

export const MOCK_PASSWORD = 'deeri-mock-1234';
export const MOCK_TEAM = { department: '제품본부', name: '목업팀', monthlyCredit: 300_000 } as const;

/** 캡처와 서명. 캡처는 모두 PNG가 있다(none은 캡처 없음). again은 서명했지만 다시 서명해 달라는 요청을 받은 것 */
export type MockCapture = 'unsigned' | 'signed' | 'again' | 'none';

export interface MockBalance {
  month: keyof MockMonths;
  amount: number;
}

export interface MockAccount {
  loginId: string;
  nickname: string;
  /** 이름(실명 자리). 지어낸 이름이다. */
  name: string;
  slackId: string;
  character: Character;
  /** 팀에 속하는지. false면 가입 요청만 보낸 사람 */
  inTeam: boolean;
  /** 취합을 모두 요청한 뒤에 팀에 들어온 사람 */
  joinsLate: boolean;
  /** 우리카드 인증을 마쳤는지. 카드번호는 지어낸 16자리 */
  cardNumber: string | null;
  /** 전월 잔액을 기입한 달과 금액, 이른 달부터. 처음 기입한 달부터 장부에 들어가고, 비어 있으면 기입 전이다. */
  balances: readonly MockBalance[];
  /** 지난달: 취합이 진행 중이다 */
  lastMonthCapture: MockCapture;
  /** 지지난달 (장부에 들어가는 사람만): 취합의 서명 기한이 지났다 */
  olderCapture: MockCapture;
  /** 로그인 실패 3번으로 잠긴 계정 */
  blocked: boolean;
  /** 마지막 수집이 사이트 오류로 실패한 계정 */
  siteError: boolean;
  /** 로그인 안내에 찍는 한 줄 설명 */
  shows: string;
}

const character = (body: number, hat: number, face: number, neck: number): Character => ({ body, hat, face, neck });
const card = (suffix: string): string => `942099990000${suffix}`;

/** 지지난달에 처음 기입한 전월 잔액 */
const since = (amount: number): MockBalance => ({ month: 'beforePrevious', amount });

const base = {
  inTeam: true,
  joinsLate: false,
  olderCapture: 'signed',
  blocked: false,
  siteError: false,
} as const;

export const MOCK_ADMIN_LOGIN = 'mock_admin';
export const MOCK_GATE_BLOCKER_LOGIN = 'mock_member3';
/** 다시 서명해 달라는 요청을 받은 사람 */
export const MOCK_AGAIN_LOGIN = 'mock_member7';
/** 자리를 비워 서명하지 못하는 사람 */
export const MOCK_AWAY_LOGIN = 'mock_member8';

export const MOCK_ACCOUNTS: readonly MockAccount[] = [
  {
    ...base,
    loginId: MOCK_ADMIN_LOGIN,
    nickname: '목업관리',
    name: '한관리',
    slackId: 'U0MOCK0001',
    character: character(0, 1, 0, 1),
    cardNumber: card('1001'),
    balances: [since(150_000)],
    lastMonthCapture: 'unsigned',
    shows: '운영자 + 팀 관리자 + 복후비·자산·주간보고서 관리자. 지난달 취합에 서명 전, 신규 내역 있음',
  },
  {
    ...base,
    loginId: 'mock_member1',
    nickname: '서명완료',
    name: '오서명',
    slackId: 'U0MOCK0002',
    character: character(1, 0, 1, 0),
    cardNumber: card('1002'),
    balances: [since(42_000)],
    lastMonthCapture: 'signed',
    olderCapture: 'unsigned',
    shows: '지난달 취합에 서명 완료. 지지난달은 서명하지 않아 자동 서명됨. 자산은 서명한 뒤에 목록을 고침',
  },
  {
    ...base,
    loginId: 'mock_member2',
    nickname: '서명전',
    name: '유서전',
    slackId: 'U0MOCK0003',
    character: character(2, 2, 2, 2),
    cardNumber: card('1003'),
    balances: [since(87_500), { month: 'current', amount: 40_000 }],
    lastMonthCapture: 'unsigned',
    shows: '지난달 취합에 서명 전(캡처 있음). 전월 잔액을 이번 달에 40,000원으로 고침 → 지난달 장부는 고치기 전 값 그대로',
  },
  {
    ...base,
    loginId: MOCK_GATE_BLOCKER_LOGIN,
    nickname: '캡처없음',
    name: '노캡처',
    slackId: 'U0MOCK0004',
    character: character(0, 2, 1, 0),
    cardNumber: card('1004'),
    balances: [since(10_000)],
    lastMonthCapture: 'none',
    olderCapture: 'none',
    siteError: true,
    shows: '캡처가 없어 지난달·지지난달 취합에서 빠짐(요청 창에서 고를 수 없음). 장부에는 들어감. 마지막 수집 실패(SITE_ERROR)',
  },
  {
    ...base,
    loginId: 'mock_member4',
    nickname: '잔액미기입',
    name: '공잔액',
    slackId: 'U0MOCK0005',
    character: character(1, 1, 2, 1),
    cardNumber: card('1005'),
    balances: [],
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
    balances: [since(63_000)],
    lastMonthCapture: 'signed',
    blocked: true,
    shows: '로그인 실패 3번으로 잠김(재인증 필요). 지난달 취합에는 서명 완료',
  },
  {
    ...base,
    loginId: 'mock_member6',
    nickname: '미인증',
    name: '신미인',
    slackId: 'U0MOCK0007',
    character: character(0, 0, 2, 2),
    cardNumber: null,
    balances: [],
    lastMonthCapture: 'none',
    shows: '팀원이지만 우리카드 인증 전',
  },
  {
    ...base,
    loginId: MOCK_AGAIN_LOGIN,
    nickname: '다시서명',
    name: '고다시',
    slackId: 'U0MOCK0009',
    character: character(1, 0, 2, 1),
    cardNumber: card('1007'),
    balances: [{ month: 'previous', amount: 31_000 }],
    lastMonthCapture: 'again',
    olderCapture: 'none',
    shows: '복후비(지난달)와 주간보고서(이번 주)에서 다시 서명해 달라는 요청을 받음. 전월 잔액을 지난달에 처음 기입 → 지지난달 장부에서 빠짐',
  },
  {
    ...base,
    loginId: MOCK_AWAY_LOGIN,
    nickname: '연차중',
    name: '연부재',
    slackId: 'U0MOCK0010',
    character: character(2, 1, 1, 1),
    cardNumber: card('1008'),
    balances: [since(55_000), { month: 'previous', amount: -20_000 }],
    lastMonthCapture: 'unsigned',
    olderCapture: 'unsigned',
    shows: '어느 취합에도 서명하지 못함. 엑셀은 이 사람의 서명 없이도 받을 수 있음. 전월 잔액을 지난달에 -20,000원으로 고침',
  },
  {
    ...base,
    joinsLate: true,
    loginId: 'mock_member9',
    nickname: '새로온',
    name: '신입사',
    slackId: 'U0MOCK0011',
    character: character(0, 1, 1, 2),
    cardNumber: card('1009'),
    balances: [{ month: 'current', amount: 25_000 }],
    lastMonthCapture: 'none',
    shows: '취합을 요청한 뒤에 들어와 대상이 아님(「취합 요청」에서 골라 더할 수 있음). 전월 잔액을 이번 달에 처음 기입 → 지난달 장부에서 빠짐',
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
    balances: [],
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
