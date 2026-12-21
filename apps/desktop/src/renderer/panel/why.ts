/**
 * 꺼진 버튼을 눌렀을 때 캐릭터가 말풍선으로 하는 말(해요체). 화면에는 따로 적지 않는다.
 * 한 줄은 12자, 세 줄까지다(common/pet-bubble.ts). 줄바꿈(\n)은 정해 둔 자리에서만 한다.
 */
export const WHY = {
  loading: '불러오고 있어요.',
  // 취합
  ledgerNotReady: '취합이 끝나면\n받을 수 있어요.',
  welfareThisMonth: '이번 달은 다음 달부터\n취합할 수 있어요.',
  weeklyOtherWeek: '다른 주의 취합이\n끝나야 해요.',
  compileNotReady: '취합이 끝나면\n정리할 수 있어요.',
  compileEmpty: '아직 적은 업무가\n없어요.',
  finalNotReady: '정리를 마치면\n받을 수 있어요.',
  finalNotCollected: '취합과 정리를\n마치면 받을 수\n있어요.',
  pastNoFinal: '정리를 마친\n취합만 받을 수\n있어요.',
  nobodyToAsk: '고를 수 있는\n사람이 없어요.',
  // 서명
  signFirst: '서명을 먼저\n그려 주세요.',
  noStrokes: '아직 그린 서명이\n없어요.',
  // 주간보고서
  weeklyNotAsked: '취합을 요청하면\n서명할 수 있어요.',
  weeklyNoEntry: '업무를 적으면\n서명할 수 있어요.',
  weeklyNotTarget: '이번 취합의\n대상이 아니에요.',
  weeklyNeverAsked: '취합을 요청하지\n않은 주예요.',
  weeklyDeemed: '기한이 지나 자동\n서명됐어요.',
  weeklyLocked: '마감되어 고칠 수\n없어요.',
  weeklyPast: '지난 업무는 보기만\n할 수 있어요.',
  // 복후비
  managerUnverify: '관리자 권한을\n넘긴 뒤에 해제해\n주세요.',
  noVerifiedMember: '인증한 팀원이\n아직 없어요.',
  unchanged: '바꾼 값이 없어요.',
  // 자산
  optionLast: '항목은 하나 이상\n있어야 해요.',
  // 주차
  parkingApplying: '주차 관리자가\n처리하고 있어요.',
  // 회의실
  slotPast: '지난 시간은\n예약할 수 없어요.',
  repeatFirstDay: '첫 날의 요일은\n뺄 수 없어요.',
  repeatClash: '겹치는 날이 있어\n반복할 수 없어요.',
  // 휴가
  leaveFullOnly: '이 휴가는 하루\n단위로만 써요.',
  lineFull: '결재자 자리가\n다 찼어요.',
  referenceFull: '참조자 자리가\n다 찼어요.',
  // 내 정보
  menuDefault: '이미 처음\n그대로예요.',
  characterSame: '바꾼 것이 없어요.',
  // 가입
  idCheckFirst: '아이디를 먼저\n확인해 주세요.',
  autoOn: '자동 요청이 켜져\n있어요. 설정에서\n끌 수 있어요.',
} as const;

/** 다른 달의 취합이 끝나야 이 달을 요청할 수 있다. */
export const welfareBlockedWhy = (monthNumber: number): string => `${monthNumber}월 취합이\n끝나야 해요.`;
/** 참석자를 더 고를 수 없다. */
export const attendeesFullWhy = (max: number): string => `참석자는 ${max}명까지\n고를 수 있어요.`;

/** Button이 아닌 것(칩, 요일, 체크 줄)을 까닭과 함께 끌 때 붙이는 속성. 꺼져 있지 않으면 빈 객체다. */
export const whyProps = (
  off: boolean,
  why: string,
): {
  'aria-disabled'?: true;
  onClickCapture?: (event: { preventDefault(): void; stopPropagation(): void }) => void;
} =>
  off
    ? {
        'aria-disabled': true,
        onClickCapture: (event) => {
          event.preventDefault();
          event.stopPropagation();
          window.deeri.panel.tellPet(why);
        },
      }
    : {};
