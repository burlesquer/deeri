import { createHash } from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import { MINUTE_MS } from './clock.js';

interface RouteLimit {
  max: number;
  timeWindow: number;
  /** 없으면 IP별. 있으면 이 값별로 센다. */
  keyGenerator?: (request: FastifyRequest) => string;
}

/**
 * IP당 한도는 "한 사무실 전체가 같은 공인 IP로 동시에 가입한다"를 기준으로 잡는다.
 * 한 사람을 막는 것은 IP 한도가 아니라 slackId·사용자별 한도다
 * (인증번호 30초 간격·시간당 5회, 확인 실패 시간당 10회, 틀린 팀 코드 시간당 10회).
 */
const OFFICE_HEADCOUNT = 50;
const WINDOW_MS = 10 * MINUTE_MS;
const perPerson = (attempts: number): RouteLimit => ({
  max: OFFICE_HEADCOUNT * attempts,
  timeWindow: WINDOW_MS,
});

/**
 * 로그인한 사람(세션)별 한도. 같은 사무실 IP를 쓰는 다른 사람과 한도를 나눠 쓰지 않는다.
 * 토큰 자체가 아니라 해시를 열쇠로 쓴다. 토큰이 없는 요청은 IP로 센다(어차피 401이다).
 */
const perSession = (max: number): RouteLimit => ({
  max,
  timeWindow: MINUTE_MS,
  keyGenerator: (request) => {
    const authorization = request.headers.authorization;
    if (!authorization) return `ip:${request.ip}`;
    return `session:${createHash('sha256').update(authorization).digest('hex')}`;
  },
});

/** IP당 요청 제한. 라우트의 `config.rateLimit`으로 넘긴다. */
export const RATE_LIMITS = {
  /** 첫 요청 + 재요청 3번. slackId별 한도가 시간당 5회라 그 이상은 어차피 통과하지 못한다. */
  verificationRequest: perPerson(4),
  /** 오타를 감안해 8번. slackId별로는 실패 10번에서 막힌다. */
  verificationConfirm: perPerson(8),
  /** 가입 화면에서 아이디를 고르며 누르는 중복 확인. 한 사람당 8번(토큰당 한도는 20번). */
  loginIdCheck: perPerson(8),
  /** 아이디 중복·비밀번호 규칙으로 다시 내는 것까지 3번. 요청마다 유효한 인증 토큰이 필요하다. */
  signup: perPerson(3),
  /** 가입 직후 로그인 + 비밀번호 오타 3번. */
  login: perPerson(4),
  /** 동시 가입 상황과 무관하므로 그대로 둔다. */
  passwordReset: { max: 10, timeWindow: WINDOW_MS },
  /** 가입한 사람들이 곧바로 팀에 들어가므로 가입 경로와 같은 기준으로 잡는다. */
  teamJoin: perPerson(3),
  teamJoinCancel: perPerson(2),
  /** 50명이 한 팀씩 만들 수도 있다. */
  teamCreate: perPerson(1),
  /** 부서명·팀명 고치기. 오타를 몇 번 고칠 수 있을 만큼만. */
  teamUpdate: perPerson(1),
  teamLeave: perPerson(1),
  /** 관리자 한 명이 50명을 연달아 승인·거절할 수 있어야 한다. */
  teamJoinDecision: perPerson(4),
  /** 내 정보 화면. 닉네임은 고쳐 쓰기 쉬우니 4번, 비밀번호 변경은 오타를 감안해 2번, 탈퇴는 1번. */
  accountProfile: perPerson(4),
  accountPassword: perPerson(2),
  accountDelete: perPerson(1),
  /** 관리자가 복후비 관리자를 고쳐 지정하는 것까지 4번. */
  teamWelfareManager: perPerson(4),
  /** 자산 관리자 지정도 같은 기준이다. */
  teamAssetManager: perPerson(4),
  /** 주차 관리자 지정도 같은 기준이다. */
  teamParkingManager: perPerson(4),
  /** 주간보고서 관리자 지정도 같은 기준이다. */
  teamWeeklyReportManager: perPerson(4),
  /** 팀 자산 화면 조회. 한 사람당 1분에 120번. */
  assetRead: perSession(120),
  /** 자산을 한 줄씩 적고 고친다. 여러 줄을 연달아 넣을 수 있게 한 사람당 1분에 60번. */
  assetWrite: perSession(60),
  /** 서명해 확인하기. 고친 뒤 다시 서명하는 것까지 한 사람당 1분에 10번. */
  assetConfirm: perSession(10),
  /** 취합 알림은 보낼 때마다 팀원 모두에게 DM이 나간다. 한 사람당 1분에 30번. */
  assetCollection: perSession(30),
  /** 관리대장 엑셀은 만들 때마다 팀 전체를 읽는다. 1분에 20번이면 충분하다. */
  assetLedger: { max: 20, timeWindow: MINUTE_MS },
  /** 자산 슬랙 봇 토큰 등록도 매번 슬랙에 확인 요청과 시험 DM을 보낸다. 1분에 10번. */
  assetSlackToken: { max: 10, timeWindow: MINUTE_MS },
  /** 주간보고서 화면 조회. 주와 쪽을 넘기며 여러 번 나간다. 한 사람당 1분에 120번. */
  weeklyReportRead: perSession(120),
  /** 업무 적기와, 관리자가 정리하며 글을 옮겨 갈 때마다 나가는 저장. 한 사람당 1분에 60번. */
  weeklyReportWrite: perSession(60),
  /** 서명하기. 고친 뒤 다시 서명하는 것까지 한 사람당 1분에 10번. */
  weeklyReportSign: perSession(10),
  /** 취합 요청·기한 변경·회수는 그때마다 팀원에게 DM이 나간다. 한 사람당 1분에 10번. */
  weeklyReportCollection: perSession(10),
  /** 엑셀은 만들 때마다 팀 전체를 읽는다. 1분에 20번이면 충분하다. */
  weeklyReportLedger: { max: 20, timeWindow: MINUTE_MS },
  /** 슬랙 봇 토큰 등록은 매번 슬랙에 확인 요청과 시험 DM을 보낸다. 1분에 10번. */
  weeklyReportSlackToken: { max: 10, timeWindow: MINUTE_MS },
  /** 주차 할인권 화면 조회. 현황과 목록을 쪽마다 다시 읽는다. 한 사람당 1분에 120번. */
  parkingRead: perSession(120),
  /** 신청·취소·승인·반려와, 주차 관리자의 앱이 현황을 올리는 요청. 한 사람당 1분에 30번. */
  parkingWrite: perSession(30),
  /** 아사나 회의의 "봤다" 기록. 펫 메뉴를 열 때마다 한 번, 회의를 열 때마다 한 번 나간다. 한 사람당 1분에 60번. */
  asanaMeetings: perSession(60),
  /** 신호 연결. 앱이 한 번 열어 두고, 끊기면 간격을 늘려 가며 다시 붙는다. 한 사람당 1분에 20번. */
  signals: perSession(20),
  /** 팀 게시판·일정 조회. 쪽을 넘기고 글을 여닫으며 여러 번 나간다. 한 사람당 1분에 120번. */
  teamSpaceRead: perSession(120),
  /** 글·댓글·일정 쓰기와 고치기, 일정 화면 "봤다" 표시. 한 사람당 1분에 30번. */
  teamSpaceWrite: perSession(30),
  /** 달력을 넘길 때 그 해의 공휴일을 읽는다. 앱이 받아 두고 하루에 한 번만 다시 묻는다. 한 사람당 1분에 30번. */
  holidayRead: perSession(30),
  /** 공지와 내 의견 읽기, "봤다" 표시, 메뉴의 느낌표. 메뉴를 열 때마다 나간다. 한 사람당 1분에 60번. */
  supportRead: perSession(60),
  /** 의견 보내기의 몰아 보내기 막이. 실제 한도(시간당·하루)는 feedback/sendLimiter.ts가 메모리에서 센다. 한 사람당 1분에 10번. */
  feedbackSend: perSession(10),
  /** 운영 화면 조회. 한 사람당 1분에 120번. */
  operatorRead: perSession(120),
  /** 공지 쓰기·고치기·내리기, 의견 확인과 답변. 한 사람당 1분에 30번. */
  operatorWrite: perSession(30),
  /** 취합 요청·기한 변경·회수는 그때마다 팀원에게 DM이 나간다. 한 사람당 1분에 10번. */
  welfareCollection: perSession(10),
  /** 캡처 서명은 취합마다 한 번이다. 다시 그려 보내는 것까지 4번. */
  welfareSign: perPerson(4),
  /** 복후비 관리자 한 명이 팀원 50명의 전월 잔액을 연달아 기입할 수 있어야 한다. */
  welfareAdminWrite: perPerson(4),
  /** 팀 슬랙 봇 토큰 등록은 매번 슬랙에 확인 요청과 시험 DM을 보낸다. 1분에 10번. */
  welfareSlackToken: { max: 10, timeWindow: MINUTE_MS },
  /** 복리후생비 화면 조회. 화면을 오가며 여러 개가 한꺼번에 나간다. 한 사람당 1분에 120번. */
  welfareRead: perSession(120),
  /** 알림 설정·확인 표시 같은 가벼운 변경. 한 사람당 1분에 30번. */
  welfareWrite: perSession(30),
  /** 캡처 이미지는 응답이 크다. 한 사람당 1분에 30번. */
  welfareCaptureImage: perSession(30),
  /** PC가 인증 성공·수집 실패를 알리는 요청. 한 사람당 1분에 20번. */
  welfareReport: perSession(20),
  /** 한 달 치 내역 올리기. PC는 한 시간에 한두 달을 올린다. 한 사람당 1분에 30번. */
  welfareCollect: perSession(30),
  /** 캡처 올리기는 본문이 최대 16MB다. 한 사람당 1분에 6번. */
  welfareCaptureUpload: perSession(6),
  /** 장부 엑셀은 만들 때마다 팀 전체를 계산한다. 1분에 20번이면 충분하다. */
  welfareLedger: { max: 20, timeWindow: MINUTE_MS },
  /** 검색은 입력·쪽 넘김마다 나가므로 1분 단위로 한 사람당 6번. */
  teamSearch: { max: OFFICE_HEADCOUNT * 6, timeWindow: MINUTE_MS },
} as const satisfies Record<string, RouteLimit>;

export function limited(limit: RouteLimit): { config: { rateLimit: RouteLimit } } {
  return { config: { rateLimit: limit } };
}
