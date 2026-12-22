/** IPC 채널 이름. preload에서도 쓰이므로 이 파일은 런타임 의존성을 갖지 않는다. */
export const IPC = {
  updateGet: 'update:get',
  /** 창 → 메인: 새 버전이 있는지 지금 확인한다 */
  updateCheck: 'update:check',
  /** 창 → 메인: 업데이트를 시작한다(받아서 설치하거나 설치 파일 받기를 연다) */
  updateStart: 'update:start',
  /** 메인 → 두 창: 업데이트 상태가 바뀌었다 */
  updateChanged: 'update:changed',

  sessionGet: 'session:get',
  sessionRefresh: 'session:refresh',
  sessionChanged: 'session:changed',

  authLogin: 'auth:login',
  authLogout: 'auth:logout',
  authSignup: 'auth:signup',
  authLoginIdCheck: 'auth:login-id-check',
  authVerificationRequest: 'auth:verification-request',
  authVerificationConfirm: 'auth:verification-confirm',
  authPasswordReset: 'auth:password-reset',

  meCharacterUpdate: 'me:character-update',
  meRefresh: 'me:refresh',
  meProfileUpdate: 'me:profile-update',
  mePasswordChange: 'me:password-change',
  meDelete: 'me:delete',

  teamSearch: 'team:search',
  teamMine: 'team:mine',
  teamTransfer: 'team:transfer',
  teamJoin: 'team:join',
  teamJoinCancel: 'team:join-cancel',
  teamRequestApprove: 'team:request-approve',
  teamRequestReject: 'team:request-reject',
  teamRequestCount: 'team:request-count',
  teamLeave: 'team:leave',
  teamCreate: 'team:create',
  teamUpdate: 'team:update',
  teamWelfareManager: 'team:welfare-manager',
  teamAssetManager: 'team:asset-manager',
  teamParkingManager: 'team:parking-manager',
  teamWeeklyReportManager: 'team:weekly-report-manager',

  welfareOverview: 'welfare:overview',
  welfareAccount: 'welfare:account',
  welfareVerify: 'welfare:verify',
  welfareUnverify: 'welfare:unverify',
  welfareTransactions: 'welfare:transactions',
  welfareTransactionsAck: 'welfare:transactions-ack',
  welfareSummary: 'welfare:summary',
  welfareCalendar: 'welfare:calendar',
  welfareCapture: 'welfare:capture',
  welfareCaptureImage: 'welfare:capture-image',
  welfareCaptureSign: 'welfare:capture-sign',
  welfareAlarmsGet: 'welfare:alarms-get',
  welfareAlarmsSet: 'welfare:alarms-set',
  welfareAdminMembers: 'welfare:admin-members',
  welfareAdminPrevBalance: 'welfare:admin-prev-balance',
  welfareAdminZeroPrevBalances: 'welfare:admin-zero-prev-balances',
  welfareAdminCreditGet: 'welfare:admin-credit-get',
  welfareAdminCreditSet: 'welfare:admin-credit-set',
  welfareAdminCollectStatus: 'welfare:admin-collect-status',
  welfareAdminSlackGet: 'welfare:admin-slack-get',
  welfareAdminSlackSet: 'welfare:admin-slack-set',
  welfareAdminSlackClear: 'welfare:admin-slack-clear',
  welfareLedgerStatus: 'welfare:ledger-status',
  welfareAdminCollections: 'welfare:admin-collections',
  welfareAdminCollectionRequest: 'welfare:admin-collection-request',
  welfareAdminCollectionDetail: 'welfare:admin-collection-detail',
  welfareAdminCollectionDeadline: 'welfare:admin-collection-deadline',
  welfareAdminCollectionRecall: 'welfare:admin-collection-recall',
  welfareAdminCollectionMember: 'welfare:admin-collection-member',
  welfareAdminCollectionLedger: 'welfare:admin-collection-ledger',
  welfareAdminAutoCollection: 'welfare:admin-auto-collection',
  welfareAdminAutoCollectionSave: 'welfare:admin-auto-collection-save',
  welfareLedgerDownload: 'welfare:ledger-download',
  /** 패널 → 메인: 복후비 상태(인증, 신규 내역, 서명, 전월 잔액)가 바뀌었다 */
  welfareNotifyChanged: 'welfare:notify-changed',
  /** 메인 → 두 창: 복후비 요약을 다시 받아야 한다 */
  welfareChanged: 'welfare:changed',

  assetsOverview: 'assets:overview',
  assetsOptionsGet: 'assets:options-get',
  assetsOptionsSet: 'assets:options-set',
  assetsMine: 'assets:mine',
  assetsItemCreate: 'assets:item-create',
  assetsItemUpdate: 'assets:item-update',
  assetsItemDelete: 'assets:item-delete',
  assetsConfirm: 'assets:confirm',
  assetsSignature: 'assets:signature',
  assetsMyCollections: 'assets:my-collections',
  assetsMySheet: 'assets:my-sheet',
  assetsAdminTeam: 'assets:admin-team',
  assetsAdminMember: 'assets:admin-member',
  assetsAdminCollections: 'assets:admin-collections',
  assetsAdminCollectionRequest: 'assets:admin-collection-request',
  assetsAdminCollectionDetail: 'assets:admin-collection-detail',
  assetsAdminCollectionDeadline: 'assets:admin-collection-deadline',
  assetsAdminCollectionRecall: 'assets:admin-collection-recall',
  assetsAdminCollectionMember: 'assets:admin-collection-member',
  assetsAdminCollectionLedger: 'assets:admin-collection-ledger',
  assetsAdminAutoCollection: 'assets:admin-auto-collection',
  assetsAdminAutoCollectionSave: 'assets:admin-auto-collection-save',
  assetsAdminLedgerDownload: 'assets:admin-ledger-download',
  assetsAdminSlackGet: 'assets:admin-slack-get',
  assetsAdminSlackSet: 'assets:admin-slack-set',
  assetsAdminSlackClear: 'assets:admin-slack-clear',
  /** 패널 → 메인: 팀 자산 상태(기한이 지남 등)가 바뀌었다 */
  assetsNotifyChanged: 'assets:notify-changed',
  /** 메인 → 두 창: 팀 자산 요약을 다시 받아야 한다 */
  assetsChanged: 'assets:changed',

  weeklyReportOverview: 'weekly-report:overview',
  weeklyReportMine: 'weekly-report:mine',
  weeklyReportEntryCreate: 'weekly-report:entry-create',
  weeklyReportEntryUpdate: 'weekly-report:entry-update',
  weeklyReportEntryDelete: 'weekly-report:entry-delete',
  weeklyReportPrevious: 'weekly-report:previous',
  weeklyReportImport: 'weekly-report:import',
  weeklyReportSign: 'weekly-report:sign',
  weeklyReportSignature: 'weekly-report:signature',
  weeklyReportStatus: 'weekly-report:status',
  weeklyReportAdminTeam: 'weekly-report:admin-team',
  weeklyReportAdminMember: 'weekly-report:admin-member',
  weeklyReportAdminCollections: 'weekly-report:admin-collections',
  weeklyReportAdminCollectionRequest: 'weekly-report:admin-collection-request',
  weeklyReportAdminCollectionDetail: 'weekly-report:admin-collection-detail',
  weeklyReportAdminCollectionDeadline: 'weekly-report:admin-collection-deadline',
  weeklyReportAdminCollectionRecall: 'weekly-report:admin-collection-recall',
  weeklyReportAdminCollectionMember: 'weekly-report:admin-collection-member',
  weeklyReportAdminCollectionLedger: 'weekly-report:admin-collection-ledger',
  weeklyReportAdminAutoCollection: 'weekly-report:admin-auto-collection',
  weeklyReportAdminAutoCollectionSave: 'weekly-report:admin-auto-collection-save',
  weeklyReportAdminCompile: 'weekly-report:admin-compile',
  weeklyReportAdminCompileProject: 'weekly-report:admin-compile-project',
  weeklyReportAdminCompileSummary: 'weekly-report:admin-compile-summary',
  weeklyReportAdminCompileKind: 'weekly-report:admin-compile-kind',
  weeklyReportAdminLedgerDownload: 'weekly-report:admin-ledger-download',
  weeklyReportAdminOptions: 'weekly-report:admin-options',
  weeklyReportAdminProjectsSet: 'weekly-report:admin-projects-set',
  weeklyReportAdminKindsSet: 'weekly-report:admin-kinds-set',
  weeklyReportAdminSlackGet: 'weekly-report:admin-slack-get',
  weeklyReportAdminSlackSet: 'weekly-report:admin-slack-set',
  weeklyReportAdminSlackClear: 'weekly-report:admin-slack-clear',
  /** 패널 → 메인: 취합 상태(기한이 지남 등)가 바뀌었다 */
  weeklyReportNotifyChanged: 'weekly-report:notify-changed',
  /** 메인 → 두 창: 주간보고서 요약을 다시 받아야 한다 */
  weeklyReportChanged: 'weekly-report:changed',

  teamSpaceOverview: 'team-space:overview',
  teamSpacePosts: 'team-space:posts',
  teamSpacePost: 'team-space:post',
  teamSpacePostCreate: 'team-space:post-create',
  teamSpacePostUpdate: 'team-space:post-update',
  teamSpacePostDelete: 'team-space:post-delete',
  teamSpaceCommentCreate: 'team-space:comment-create',
  teamSpaceCommentDelete: 'team-space:comment-delete',
  teamSpaceScheduleMonth: 'team-space:schedule-month',
  teamSpaceScheduleCreate: 'team-space:schedule-create',
  teamSpaceScheduleUpdate: 'team-space:schedule-update',
  teamSpaceScheduleDelete: 'team-space:schedule-delete',
  teamSpaceScheduleSeen: 'team-space:schedule-seen',
  /** 메인 → 두 창: 게시판·일정 요약(느낌표)을 다시 받아야 한다 */
  teamSpaceChanged: 'team-space:changed',

  asanaOverview: 'asana:overview',
  asanaAccount: 'asana:account',
  asanaVerify: 'asana:verify',
  asanaUnlink: 'asana:unlink',
  asanaDay: 'asana:day',
  asanaMine: 'asana:mine',
  asanaNews: 'asana:news',
  asanaSeen: 'asana:seen',
  asanaPeople: 'asana:people',
  asanaCreate: 'asana:create',
  asanaUpdate: 'asana:update',
  asanaDelete: 'asana:delete',
  asanaRepeatCheck: 'asana:repeat-check',
  /** 패널 → 메인: 기본 브라우저로 아사나의 토큰 발급 화면을 연다 */
  asanaOpenTokenPage: 'asana:open-token-page',
  /** 메인 → 두 창: 아사나 계정 상태가 바뀌었다 */
  asanaChanged: 'asana:changed',

  mailplugOverview: 'mailplug:overview',
  mailplugAccount: 'mailplug:account',
  /** 패널 → 메인: 로그인할 브라우저 창을 띄운다 */
  mailplugLogin: 'mailplug:login',
  mailplugLoginCancel: 'mailplug:login-cancel',
  mailplugLoginFinish: 'mailplug:login-finish',
  mailplugUnlink: 'mailplug:unlink',
  mailplugStatus: 'mailplug:status',
  mailplugDocs: 'mailplug:docs',
  mailplugPeople: 'mailplug:people',
  mailplugLineGet: 'mailplug:line-get',
  mailplugLineSet: 'mailplug:line-set',
  mailplugApply: 'mailplug:apply',
  mailplugWithdraw: 'mailplug:withdraw',
  /** 메인 → 두 창: 메일플러그 계정 상태나 보관한 자료가 바뀌었다 */
  mailplugChanged: 'mailplug:changed',

  parkingOverview: 'parking:overview',
  parkingStatus: 'parking:status',
  parkingAccount: 'parking:account',
  /** 패널 → 메인: 아이파킹에 로그인할 브라우저 창을 띄운다 */
  parkingLogin: 'parking:login',
  parkingLoginCancel: 'parking:login-cancel',
  parkingLoginFinish: 'parking:login-finish',
  parkingRequestCreate: 'parking:request-create',
  parkingRequestsMine: 'parking:requests-mine',
  parkingRequestCancel: 'parking:request-cancel',
  parkingRequestsAdmin: 'parking:requests-admin',
  /** 패널 → 메인: 아이파킹에서 입차 차량을 찾는다 (주차 관리자) */
  parkingCars: 'parking:cars',
  parkingApprove: 'parking:approve',
  parkingReject: 'parking:reject',
  parkingRecordApplied: 'parking:record-applied',
  parkingReleaseApplying: 'parking:release-applying',
  parkingRevoke: 'parking:revoke',
  parkingRecordRevoked: 'parking:record-revoked',
  parkingReleaseRevoking: 'parking:release-revoking',
  /** 메인 → 두 창: 주차 계정 상태나 신청이 바뀌었다 */
  parkingChanged: 'parking:changed',

  supportOverview: 'support:overview',
  supportNotices: 'support:notices',
  supportNoticeSeen: 'support:notice-seen',
  supportFeedbackList: 'support:feedback-list',
  supportFeedbackThread: 'support:feedback-thread',
  supportFeedbackSend: 'support:feedback-send',
  supportFeedbackAppend: 'support:feedback-append',
  supportFeedbackDelete: 'support:feedback-delete',
  supportFeedbackMessageDelete: 'support:feedback-message-delete',
  /** 메인 → 두 창: 공지·답글 요약(느낌표)을 다시 받아야 한다 */
  supportChanged: 'support:changed',

  operatorNotices: 'operator:notices',
  operatorNoticeCreate: 'operator:notice-create',
  operatorNoticeUpdate: 'operator:notice-update',
  operatorNoticeWithdraw: 'operator:notice-withdraw',
  operatorNoticeDelete: 'operator:notice-delete',
  operatorFeedback: 'operator:feedback',
  operatorFeedbackThread: 'operator:feedback-thread',
  operatorFeedbackReply: 'operator:feedback-reply',
  operatorFeedbackDelete: 'operator:feedback-delete',
  operatorFeedbackMessageDelete: 'operator:feedback-message-delete',
  operatorStatus: 'operator:status',
  operatorTeams: 'operator:teams',
  operatorTeamMembers: 'operator:team-members',

  holidaysYear: 'holidays:year',
  /** 메인 → 두 창: 그 해의 공휴일 목록이 바뀌었다(해를 함께 보낸다) */
  holidaysChanged: 'holidays:changed',

  menuPrefsGet: 'menu-prefs:get',
  menuPrefsSet: 'menu-prefs:set',
  /** 메인 → 두 창: 처음 메뉴 개인화(숨김, 순서)가 바뀌었다 */
  menuPrefsChanged: 'menu-prefs:changed',

  petSetInteractive: 'pet:set-interactive',
  petDragStart: 'pet:drag-start',
  petDragMove: 'pet:drag-move',
  petDragEnd: 'pet:drag-end',
  petOpenPanel: 'pet:open-panel',
  petHide: 'pet:hide',
  petReady: 'pet:ready',
  petAnimationDone: 'pet:animation-done',
  petVisibility: 'pet:visibility',
  petBubbleSide: 'pet:bubble-side',
  petBubbleSideChanged: 'pet:bubble-side-changed',
  /** 펫 창 → 메인: 메뉴를 펼친다(칩 개수). 메인이 펼칠 쪽을 정해 돌려주고, 자리가 모자라면 창을 잠깐 비켜 준다. */
  petMenuOpen: 'pet:menu-open',
  petMenuClose: 'pet:menu-close',
  /** 메인 → 펫 창: 열려 있는 메뉴가 펼쳐질 쪽이 달라졌다(끌어다 놓은 뒤, 크기를 바꾼 뒤) */
  petMenuSideChanged: 'pet:menu-side-changed',
  petZoom: 'pet:zoom',
  /** 메인 → 펫 창: 캐릭터나 메뉴의 크기 단계가 바뀌었다(단축키). 두 단계를 함께 보낸다. */
  petZoomChanged: 'pet:zoom-changed',
  petPin: 'pet:pin',
  /** 메인 → 펫 창: 캐릭터나 메뉴의 고정을 켜거나 껐다(단축키), 모두 풀었다, 또는 고정한 메뉴의 단계가 바뀌었다. 전부 함께 보낸다. */
  petPinChanged: 'pet:pin-changed',
  /** 펫 창 → 메인: 고정한 메뉴가 보고 있는 단계. 다시 켰을 때 그 단계로 펼치려고 기억한다. */
  petPinMenuLevel: 'pet:pin-menu-level',
  petPanelHidden: 'pet:panel-hidden',
  /** 메인 → 펫 창: 서버가 무언가 바뀌었다고 알렸다(주제), 또는 연결이 다시 붙었다('all'). 메뉴의 요약을 다시 받는다 */
  petSignal: 'pet:signal',
  /** 패널 창 → 메인: 캐릭터가 할 말(꺼진 버튼을 눌렀을 때의 까닭) */
  petTell: 'pet:tell',
  /** 메인 → 펫 창: 그 말을 말풍선으로 띄운다 */
  petTold: 'pet:told',
  /** 창의 왼쪽·위가 잘려 나간 만큼(common/pet-layout.ts의 clipPetWindow). macOS에서 모니터가 여러 대일 때만 0이 아니다. */
  petCut: 'pet:cut',
  /** 메인 → 펫 창: 잘려 나간 만큼이 달라졌다(창을 옮기기 직전에 보낸다) */
  petCutChanged: 'pet:cut-changed',

  panelClose: 'panel:close',
  panelGetRoute: 'panel:get-route',
  panelNavigate: 'panel:navigate',
  panelFitHeight: 'panel:fit-height',
  panelSetViewer: 'panel:set-viewer',

  clipboardCopy: 'clipboard:copy',
} as const;

/** 개발 실행일 때 메인이 렌더러 프로세스 인자에 붙이는 표시 */
export const DEV_FLAG = '--deeri-dev';

export type IpcChannel = (typeof IPC)[keyof typeof IPC];

/** 취합을 다루는 채널 묶음. 세 기능이 같은 요청을 이름만 달리해 쓴다(common/collection-payloads.ts). */
export interface CollectionChannels {
  list: IpcChannel;
  request: IpcChannel;
  detail: IpcChannel;
  deadline: IpcChannel;
  recall: IpcChannel;
  ledger: IpcChannel;
  auto: IpcChannel;
  autoSave: IpcChannel;
}

const collectionChannels = (feature: 'weeklyReport' | 'assets' | 'welfare'): CollectionChannels => ({
  list: IPC[`${feature}AdminCollections`],
  request: IPC[`${feature}AdminCollectionRequest`],
  detail: IPC[`${feature}AdminCollectionDetail`],
  deadline: IPC[`${feature}AdminCollectionDeadline`],
  recall: IPC[`${feature}AdminCollectionRecall`],
  ledger: IPC[`${feature}AdminCollectionLedger`],
  auto: IPC[`${feature}AdminAutoCollection`],
  autoSave: IPC[`${feature}AdminAutoCollectionSave`],
});
export const WEEKLY_REPORT_COLLECTION_CHANNELS = collectionChannels('weeklyReport');
export const ASSET_COLLECTION_CHANNELS = collectionChannels('assets');
export const WELFARE_COLLECTION_CHANNELS = collectionChannels('welfare');
