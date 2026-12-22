import type {
  MailplugAccountView,
  MailplugApplyInput,
  MailplugDocRef,
  MailplugDocsQuery,
  MailplugDocsView,
  MailplugLine,
  MailplugOverview,
  MailplugPerson,
  MailplugStatusQuery,
  MailplugStatusView,
} from './mailplug';
import type {
  AsanaAccountView,
  AsanaBooking,
  AsanaBookingInput,
  AsanaBookingRef,
  AsanaBookingUpdateInput,
  AsanaDayQuery,
  AsanaDayView,
  AsanaNews,
  AsanaOverview,
  AsanaPerson,
  AsanaRepeatCheckInput,
  AsanaRepeatClash,
  AsanaVerifyInput,
} from './asana';
import type { AssetsApi } from './assets-api';
import type { CollectionAdminApi, CollectionMemberRefInput } from './collection-payloads';
import type { WeeklyReportApi } from './weekly-report-api';
import type { PanelViewerInput } from './payloads';
import type { HolidaysApi } from './holidays-api';
import type { ParkingApi } from './parking-api';
import type { TeamSpaceApi } from './team-space-api';
import type { OperatorApi, SupportApi } from './support-api';
import type { AppUpdateState } from './app-update';
import type { MenuPrefs } from './menu-prefs';
import type { BubbleSide, MenuSide } from './pet-layout';
import type { PetPins } from './pet-pin';
import type { PetZooms } from './pet-zoom';
import type {
  AccountDeleteRequest,
  AdminTransferRequest,
  AssetManagerAssignRequest,
  ParkingManagerAssignRequest,
  CharacterUpdateRequest,
  JoinDecisionRequest,
  LoginRequest,
  PasswordChangeRequest,
  ProfileUpdateRequest,
  TeamCreateRequest,
  TeamDto,
  TeamJoinRequest,
  TeamLeaveRequest,
  TeamSearchResult,
  TeamUpdateRequest,
  UserDto,
  VerificationConfirm,
  VerificationRequest,
  VerificationRequestResult,
  WelfareAdminMembersDto,
  WelfareAlarmsDto,
  WelfareCalendarDto,
  WelfareCaptureDto,
  WelfareCaptureImageDto,
  WelfareCollectionMemberDto,
  WelfareCollectionRequest,
  WelfareCollectStatusDto,
  WelfareCreditDto,
  WelfareCreditRequest,
  WelfareLedgerStatusDto,
  WeeklyReportManagerAssignRequest,
  WelfareManagerAssignRequest,
  WelfareMonthQuery,
  WelfareOverviewDto,
  WelfareSlackDto,
  WelfareSlackTokenRequest,
  WelfareSummaryDto,
  WelfareTransactionsDto,
  WelfareTransactionsQuery,
  WelfareVerifyRequest,
} from '@deeri/shared';
import type { WelfareAccountView } from './welfare-account';
import type {
  LedgerSaveResult,
  LoginIdAvailability,
  LoginIdCheckInput,
  PasswordResetInput,
  SignupInput,
  TeamSearchInput,
  VerificationConfirmed,
  WelfarePrevBalanceInput,
  WelfareSignInput,
} from './payloads';
import type { Result } from './result';
import type { PetVisibility } from './pet-visibility';
import type { PanelLocation, PanelRoute } from './routes';

export type Unsubscribe = () => void;

/** 펫 창이 받는 신호: 서버가 알린 주제, 또는 연결이 다시 붙어 전부 다시 받아야 하는 때 */
export type PetSignal = import('@deeri/shared').SignalTopic | 'all';
export interface Done {
  ok: true;
}

/** preload가 contextBridge로 내보내는 `window.deeri`의 전체 모양 */
export interface DeeriApi {
  /** 앱 업데이트: 새 버전 확인과 설치 */
  update: {
    get(): Promise<AppUpdateState>;
    check(): void;
    start(): void;
    onChanged(listener: (state: AppUpdateState) => void): Unsubscribe;
  };
  app: {
    /** 패키징하지 않은 개발 실행인지. 개발자용 안내 문구를 보여 줄 때만 쓴다. */
    isDev: boolean;
  };
  session: {
    get(): Promise<UserDto | null>;
    /** 토큰은 있는데 서버에 닿지 못해 로그아웃처럼 보이는 경우 다시 확인한다. */
    refresh(): Promise<UserDto | null>;
    onChanged(listener: (user: UserDto | null) => void): Unsubscribe;
  };
  auth: {
    login(input: LoginRequest): Promise<Result<UserDto>>;
    logout(): Promise<Result<Done>>;
    signup(input: SignupInput): Promise<Result<UserDto>>;
    /** 가입 중 아이디 중복 확인. 슬랙 인증을 마친 뒤에만 쓸 수 있다. */
    checkLoginId(input: LoginIdCheckInput): Promise<Result<LoginIdAvailability>>;
    requestVerification(input: VerificationRequest): Promise<Result<VerificationRequestResult>>;
    confirmVerification(input: VerificationConfirm): Promise<Result<VerificationConfirmed>>;
    resetPassword(input: PasswordResetInput): Promise<Result<Done>>;
  };
  me: {
    updateCharacter(input: CharacterUpdateRequest): Promise<Result<UserDto>>;
    /** /me를 다시 받아 세션에 반영한다. (가입 승인 여부 확인 등) */
    refresh(): Promise<Result<UserDto>>;
    /** 닉네임을 바꾼다. */
    updateProfile(input: ProfileUpdateRequest): Promise<Result<UserDto>>;
    /** 비밀번호를 바꾼다. 다른 기기의 세션은 끊긴다. */
    changePassword(input: PasswordChangeRequest): Promise<Result<Done>>;
    /** 회원 탈퇴. 성공하면 로그아웃된 상태가 되고 패널이 닫힌다. */
    deleteAccount(input: AccountDeleteRequest): Promise<Result<Done>>;
  };
  team: {
    /** 로그인한 사람만 찾을 수 있다. */
    /** 팀 이름으로만 찾는다. 결과의 팀 코드는 가려져 있다. */
    search(input: TeamSearchInput): Promise<Result<TeamSearchResult>>;
    mine(): Promise<Result<TeamDto>>;
    transfer(input: AdminTransferRequest): Promise<Result<TeamDto>>;
    /** 팀이 없는 사람이 가입을 요청한다: 찾은 팀의 id나, 전해 들은 팀 코드 중 하나로. 관리자가 승인해야 팀원이 된다. */
    join(input: TeamJoinRequest): Promise<Result<UserDto>>;
    cancelJoin(): Promise<Result<UserDto>>;
    /** 관리자만: 가입 요청을 승인/거절한다. 바뀐 팀을 돌려준다. */
    approveRequest(input: JoinDecisionRequest): Promise<Result<TeamDto>>;
    rejectRequest(input: JoinDecisionRequest): Promise<Result<TeamDto>>;
    /** 내가 관리자인 팀에서 승인을 기다리는 요청 수. 관리자가 아니면 0. */
    requestCount(): Promise<Result<number>>;
    leave(input: TeamLeaveRequest): Promise<Result<UserDto>>;
    /** 팀이 없는 사람이 새 팀을 만들고 관리자가 된다. */
    create(input: TeamCreateRequest): Promise<Result<TeamDto>>;
    /** 부서명·팀명 고치기 (팀 관리자만) */
    update(input: TeamUpdateRequest): Promise<Result<TeamDto>>;
    /** 관리자만: 팀원(자신 포함) 한 명을 복후비 관리자로 지정한다. 내 완장도 바로 바뀐다. */
    assignWelfareManager(input: WelfareManagerAssignRequest): Promise<Result<TeamDto>>;
    /** 관리자만: 팀원(자신 포함) 한 명을 자산 관리자로 지정한다. 내 완장도 바로 바뀐다. */
    assignAssetManager(input: AssetManagerAssignRequest): Promise<Result<TeamDto>>;
    /** 관리자만: 팀원(자신 포함) 한 명을 주차 관리자로 지정한다. 내 완장도 바로 바뀐다. */
    assignParkingManager(input: ParkingManagerAssignRequest): Promise<Result<TeamDto>>;
    /** 관리자만: 팀원(자신 포함) 한 명을 주간보고서 관리자로 지정한다. 내 완장도 바로 바뀐다. */
    assignWeeklyReportManager(input: WeeklyReportManagerAssignRequest): Promise<Result<TeamDto>>;
  };
  /** 복리후생비. 팀이 있어야 하고, 계정 조회/인증과 요약 말고는 우리카드 인증을 마쳐야 쓸 수 있다. */
  welfare: CollectionAdminApi<WelfareCollectionRequest, WelfareLedgerStatusDto> & {
    /** 메뉴의 느낌표와 잠금에 쓰는 요약 */
    overview(): Promise<Result<WelfareOverviewDto>>;
    /** 서버의 계정 상태에 이 PC의 상태(인증 중, 마지막 실패, 저장 여부)를 덧씌운 값 */
    account(): Promise<Result<WelfareAccountView>>;
    /**
     * 이 PC에서 우리카드 인증을 시작한다(최초/재인증). 결과는 onChanged가 온 뒤 account()로 확인한다.
     * 아이디와 비밀번호는 메인 프로세스까지만 가고 서버로는 가지 않는다.
     */
    verify(input: WelfareVerifyRequest): Promise<Result<WelfareAccountView>>;
    /**
     * 인증 해제: 미인증으로 돌아가고, 이 PC에 저장한 우리카드 계정을 지우고 수집을 멈춘다.
     * 수집한 내역과 캡처는 서버에 남는다. 복후비 관리자는 FORBIDDEN.
     */
    unverify(): Promise<Result<WelfareAccountView>>;
    transactions(input: WelfareTransactionsQuery): Promise<Result<WelfareTransactionsDto>>;
    /** 신규 내역을 확인함으로 표시한다. */
    ackTransactions(): Promise<Result<Done>>;
    summary(): Promise<Result<WelfareSummaryDto>>;
    calendar(input: WelfareMonthQuery): Promise<Result<WelfareCalendarDto>>;
    capture(input: WelfareMonthQuery): Promise<Result<WelfareCaptureDto>>;
    captureImage(input: WelfareMonthQuery): Promise<Result<WelfareCaptureImageDto>>;
    /** 캡처에 서명한다. 관리자가 취합을 요청한 뒤에만 할 수 있고, 되돌릴 수 없다. */
    signCapture(input: WelfareSignInput): Promise<Result<WelfareCaptureDto>>;
    alarms(): Promise<Result<WelfareAlarmsDto>>;
    setAlarms(input: WelfareAlarmsDto): Promise<Result<WelfareAlarmsDto>>;
    /** 아래는 복후비 관리자만(취합을 다루는 CollectionAdminApi도 같다) */
    adminMembers(): Promise<Result<WelfareAdminMembersDto>>;
    setPrevBalance(input: WelfarePrevBalanceInput): Promise<Result<WelfareAdminMembersDto>>;
    /** 인증한 팀원 모두의 전월 잔액을 0원으로 맞춘다(이미 넣은 값도 덮어쓴다). */
    zeroPrevBalances(): Promise<Result<WelfareAdminMembersDto>>;
    adminCredit(): Promise<Result<WelfareCreditDto>>;
    setAdminCredit(input: WelfareCreditRequest): Promise<Result<WelfareCreditDto>>;
    /** 팀원별 수집 상태 */
    collectStatus(): Promise<Result<WelfareCollectStatusDto>>;
    /** 팀의 슬랙 봇 설정. 토큰 원문은 돌아오지 않는다. */
    slack(): Promise<Result<WelfareSlackDto>>;
    /** 팀 봇 토큰을 서버가 실제로 확인한 뒤 저장한다. 토큰은 보낸 뒤 메인 프로세스에도 남지 않는다. */
    setSlackToken(input: WelfareSlackTokenRequest): Promise<Result<WelfareSlackDto>>;
    /** 팀 봇 토큰을 지우고 기본 봇으로 돌아간다. */
    clearSlackToken(): Promise<Result<WelfareSlackDto>>;
    /** 그 달의 취합과, 장부에 들어갈 사람들의 서명·캡처 상태 */
    ledgerStatus(input: WelfareMonthQuery): Promise<Result<WelfareLedgerStatusDto>>;
    /** 그 취합에서 한 사람이 서명한 캡처 */
    collectionMember(input: CollectionMemberRefInput): Promise<Result<WelfareCollectionMemberDto>>;
    /** 월별 장부를 받아 저장 창을 띄우고 고른 자리에 쓴다. 파일은 메인 프로세스가 쓴다. */
    downloadLedger(input: WelfareMonthQuery): Promise<Result<LedgerSaveResult>>;
    /** 화면에서 복후비 상태를 바꿨음을 알린다: 펫 메뉴의 느낌표와 잠금이 다시 계산된다. */
    notifyChanged(): void;
    onChanged(listener: () => void): Unsubscribe;
  };
  /** 팀 자산. 팀이 있어야 쓸 수 있다. (모양은 assets-api.ts) */
  assets: AssetsApi;
  /** 주간보고서. 팀이 있어야 쓸 수 있다. (모양은 weekly-report-api.ts) */
  weeklyReport: WeeklyReportApi;
  /** 주차 할인권. 팀이 있어야 쓸 수 있다. (모양은 parking-api.ts) */
  parking: ParkingApi;
  /** 팀 게시판과 팀 일정. 팀이 있어야 쓸 수 있다. (모양은 team-space-api.ts) */
  teamSpace: TeamSpaceApi;
  /** 쉬는 날(공휴일). 달력이 주말과 함께 표시한다. (모양은 holidays-api.ts) */
  holidays: HolidaysApi;
  /** 공지와 의견. 로그인만 하면 쓴다. (모양은 support-api.ts) */
  support: SupportApi;
  /** 운영 화면. 운영자만 쓴다. (모양은 support-api.ts) */
  operator: OperatorApi;
  /** 아사나 회의실 예약. 토큰은 메인 프로세스에만 있고, 계정 조회와 인증 말고는 인증을 마쳐야 쓸 수 있다. */
  asana: {
    /** 메뉴의 느낌표와 잠금에 쓰는 상태. 아사나에 묻지 않고 이 PC의 보관함만 본다. */
    overview(): Promise<Result<AsanaOverview>>;
    account(): Promise<Result<AsanaAccountView>>;
    /** 토큰으로 내 정보를 불러와 확인하고 이 PC에 저장한다. 확인되기 전에는 예전 토큰을 지우지 않는다. */
    verify(input: AsanaVerifyInput): Promise<Result<AsanaAccountView>>;
    /** 인증 해제: 이 PC에 저장한 토큰을 지운다. 아사나에 있는 토큰은 그대로 남는다. */
    unlink(): Promise<Result<AsanaAccountView>>;
    /** 한 층의 하루: 룸들과 그날의 예약 */
    day(input: AsanaDayQuery): Promise<Result<AsanaDayView>>;
    /** 아직 끝나지 않은 내 회의: 내가 담당자인 예약과, 참석자로 들어 있는 남의 회의 */
    mine(): Promise<Result<readonly AsanaBooking[]>>;
    /** 새로 참석하게 된 회의. 아사나에서 참석 회의를 읽고, 그 가운데 아직 보지 않은 것을 Deeri 서버에 묻는다. 인증 전이면 빈 목록이다. */
    news(): Promise<Result<AsanaNews>>;
    /** 내 회의에서 눌러 본 회의 하나를 본 것으로 한다: 그 회의의 느낌표가 사라진다. */
    seen(input: AsanaBookingRef): Promise<Result<Done>>;
    /** 참석자로 고를 수 있는 사람들 */
    people(): Promise<Result<readonly AsanaPerson[]>>;
    create(input: AsanaBookingInput): Promise<Result<AsanaBooking>>;
    /** 내가 담당자인 예약만 고치고 지울 수 있다. */
    update(input: AsanaBookingUpdateInput): Promise<Result<AsanaBooking>>;
    remove(input: AsanaBookingRef): Promise<Result<Done>>;
    /** 그 시간으로 반복하면 앞으로 석 달 동안 다른 회의와 겹치는 날들. 없으면 빈 목록 */
    repeatCheck(input: AsanaRepeatCheckInput): Promise<Result<readonly AsanaRepeatClash[]>>;
    openTokenPage(): void;
    onChanged(listener: () => void): Unsubscribe;
  };
  /** 메일플러그 연차. 로그인은 이 PC의 전용 브라우저 프로필에만 있고, 계정 화면 말고는 로그인을 마쳐야 쓸 수 있다. */
  mailplug: {
    /** 메뉴의 느낌표와 잠금에 쓰는 상태. 메일플러그에 묻지 않고 이 PC에 적어 둔 것만 본다. */
    overview(): Promise<Result<MailplugOverview>>;
    account(): Promise<Result<MailplugAccountView>>;
    /** 로그인할 브라우저 창을 띄운다. 로그인 결과는 onChanged로 알려 온다. */
    login(): Promise<Result<MailplugAccountView>>;
    cancelLogin(): Promise<Result<MailplugAccountView>>;
    /** 「로그인 완료」: 로그인 창을 닫게 하고 로그인을 확인한다. */
    finishLogin(): Promise<Result<MailplugAccountView>>;
    /** 인증 해제: 이 PC의 로그인과 불러온 자료를 지운다. */
    unlink(): Promise<Result<MailplugAccountView>>;
    /** 남은 연차와 그 달의 달력. 보관해 둔 자료를 먼저 주고(refreshing), 새로 받으면 onChanged로 알린다. */
    status(input: MailplugStatusQuery): Promise<Result<MailplugStatusView>>;
    /** 내 신청 문서 */
    docs(input: MailplugDocsQuery): Promise<Result<MailplugDocsView>>;
    /** 결재선에 넣을 수 있는 구성원 */
    people(): Promise<Result<readonly MailplugPerson[]>>;
    /** 저장해 둔 결재선. 없으면 null */
    line(): Promise<Result<MailplugLine | null>>;
    saveLine(input: MailplugLine): Promise<Result<MailplugLine>>;
    apply(input: MailplugApplyInput): Promise<Result<Done>>;
    /** 결재 대기 문서를 철회한다. 메일플러그에서 바로 지워져 되돌릴 수 없다. */
    withdraw(input: MailplugDocRef): Promise<Result<Done>>;
    onChanged(listener: () => void): Unsubscribe;
  };
  /** 처음 메뉴 개인화(숨김, 순서). 이 PC에 계정별로 저장한다. */
  menu: {
    /** 로그인한 계정의 설정. 저장한 적이 없거나 로그아웃 상태면 기본값 */
    prefs(): Promise<MenuPrefs>;
    setPrefs(input: MenuPrefs): Promise<Result<MenuPrefs>>;
    onPrefsChanged(listener: (prefs: MenuPrefs) => void): Unsubscribe;
  };
  pet: {
    setInteractive(interactive: boolean): void;
    dragStart(): void;
    dragMove(): void;
    dragEnd(): void;
    openPanel(route: PanelRoute): void;
    /** 잠들어 사라지게 한다. 다시 보이기는 트레이나 앱 재실행으로 한다. */
    hide(): void;
    /** 펫 창이 그려졌음을 알리고 지금 상태를 받는다. 앱을 켠 뒤 처음이면 나타나는 전환이 시작된다. */
    ready(): Promise<PetVisibility>;
    onVisibility(listener: (visibility: PetVisibility) => void): Unsubscribe;
    /** 전환 애니메이션이 끝났음을 알린다. */
    animationDone(seq: number): void;
    /** 말풍선이 캐릭터의 어느 쪽에 뜰지. 메인 프로세스가 창과 화면의 자리로 정한다. */
    bubbleSide(): Promise<BubbleSide>;
    /** 끌어다 놓거나 화면 구성이 바뀌어 말풍선 쪽이 달라졌다. */
    onBubbleSide(listener: (side: BubbleSide) => void): Unsubscribe;
    /**
     * 메뉴를 펼친다고 알리고(칩 개수) 펼칠 쪽을 받는다. 위아래 모두 자리가 모자라면 메인 프로세스가 창을 잠깐 비켜 준다.
     * 열려 있는 동안 칩 개수가 달라지면 다시 부른다.
     */
    menuOpen(chips: number): Promise<Result<MenuSide>>;
    /** 메뉴를 닫았다. 비켜 있던 창이 쉬는 자리로 돌아간다. */
    menuClose(): void;
    /** 열려 있는 메뉴가 펼쳐질 쪽이 달라졌다(끌어다 놓은 뒤, 크기를 바꾼 뒤). */
    onMenuSide(listener: (side: MenuSide) => void): Unsubscribe;
    /** 캐릭터와 메뉴의 크기 단계(common/pet-zoom.ts). 단축키는 메인 프로세스가 받고, 펫 창은 이 값대로 그린다. */
    zoom(): Promise<PetZooms>;
    onZoom(listener: (zooms: PetZooms) => void): Unsubscribe;
    /**
     * 무엇을 고정했는지(common/pet-pin.ts). 단축키(고정은 Ctrl/Cmd + L, 메뉴는 Alt/Option을 더해서, 모두 풀기는 Ctrl/Cmd + U)는 메인 프로세스가 받는다:
     * 캐릭터를 고정하면 끌어도 움직이지 않고, 메뉴를 고정하면 펫 창이 펼친 채로 둔다.
     */
    pins(): Promise<PetPins>;
    onPins(listener: (pins: PetPins) => void): Unsubscribe;
    /** 고정한 메뉴가 보고 있는 단계를 알린다. 숨었다 돌아오거나 앱을 다시 켰을 때 그 단계로 펼친다. */
    rememberMenuLevel(level: string): void;
    /** 창의 왼쪽·위가 잘려 나간 만큼. 펫 창은 그만큼 캐릭터를 당겨 그린다(common/pet-layout.ts의 clipPetWindow). */
    cut(): Promise<{ x: number; y: number }>;
    onCut(listener: (cut: { x: number; y: number }) => void): Unsubscribe;
    /** 패널 창이 닫혔다(X, Esc, 앱이 닫은 경우 모두). 메뉴를 보던 자리로 다시 펼치는 데 쓴다. */
    onPanelHidden(listener: () => void): Unsubscribe;
    /** 서버가 밀어 준 신호. 그 주제의 요약을 다시 받는다. 'all'은 연결이 끊겼다 다시 붙은 때라 전부 다시 받는다. */
    onSignal(listener: (topic: PetSignal) => void): Unsubscribe;
    /** 패널이 캐릭터에게 시킨 말(꺼진 버튼을 눌렀을 때의 까닭). 말풍선으로 띄운다. */
    onTold(listener: (text: string) => void): Unsubscribe;
  };
  panel: {
    close(): void;
    getRoute(): Promise<PanelLocation>;
    onNavigate(listener: (location: PanelLocation) => void): Unsubscribe;
    /** 화면 내용의 높이를 알려 창 높이를 맞춘다. */
    fitHeight(height: number): void;
    /** 넓은 화면(캡처 크게 보기, 주간보고서)을 쓰는 동안 창을 넓고 높게 한다. 높이를 주면 그 높이로 하고, false면 원래 크기로 돌아간다. */
    setViewer(on: PanelViewerInput): void;
    /** 캐릭터가 말풍선으로 말하게 한다: 꺼진 버튼을 눌렀을 때 그 까닭(common/pet-bubble.ts의 길이 안에서). */
    tellPet(text: string): void;
  };
  clipboard: {
    copy(text: string): Promise<Result<Done>>;
  };
}
