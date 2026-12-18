import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import type { DeeriApi, Unsubscribe } from '../common/api';
import { DEV_FLAG, IPC, WELFARE_COLLECTION_CHANNELS, type IpcChannel } from '../common/ipc';
import { createAssetsApi } from './assets';
import { createCollectionAdminApi } from './collections';
import { createWeeklyReportApi } from './weekly-report';
import { createHolidaysApi } from './holidays';
import { createParkingApi } from './parking';
import { createOperatorApi, createSupportApi } from './support';
import { createTeamSpaceApi } from './team-space';

/**
 * 렌더러에 노출되는 유일한 통로.
 * ipcRenderer 자체는 내보내지 않고, 정해진 채널만 부르는 함수들만 내보낸다.
 */
const invoke = <T>(channel: IpcChannel, payload?: unknown): Promise<T> =>
  ipcRenderer.invoke(channel, payload) as Promise<T>;

const send = (channel: IpcChannel, payload?: unknown): void => ipcRenderer.send(channel, payload);

function subscribe<T>(channel: IpcChannel, listener: (value: T) => void): Unsubscribe {
  const wrapped = (_event: IpcRendererEvent, value: T): void => listener(value);
  ipcRenderer.on(channel, wrapped);
  return () => {
    ipcRenderer.removeListener(channel, wrapped);
  };
}

/** 메인이 창을 만들 때 additionalArguments로 넘긴 표시. 샌드박스된 preload는 app 모듈을 쓸 수 없다. */
const isDev = process.argv.includes(DEV_FLAG);

const api: DeeriApi = {
  update: {
    get: () => invoke(IPC.updateGet),
    check: () => send(IPC.updateCheck),
    start: () => send(IPC.updateStart),
    onChanged: (listener) => subscribe(IPC.updateChanged, listener),
  },
  app: { isDev },
  session: {
    get: () => invoke(IPC.sessionGet),
    refresh: () => invoke(IPC.sessionRefresh),
    onChanged: (listener) => subscribe(IPC.sessionChanged, listener),
  },
  auth: {
    login: (input) => invoke(IPC.authLogin, input),
    logout: () => invoke(IPC.authLogout),
    signup: (input) => invoke(IPC.authSignup, input),
    checkLoginId: (input) => invoke(IPC.authLoginIdCheck, input),
    requestVerification: (input) => invoke(IPC.authVerificationRequest, input),
    confirmVerification: (input) => invoke(IPC.authVerificationConfirm, input),
    resetPassword: (input) => invoke(IPC.authPasswordReset, input),
  },
  me: {
    updateCharacter: (input) => invoke(IPC.meCharacterUpdate, input),
    refresh: () => invoke(IPC.meRefresh),
    updateProfile: (input) => invoke(IPC.meProfileUpdate, input),
    changePassword: (input) => invoke(IPC.mePasswordChange, input),
    deleteAccount: (input) => invoke(IPC.meDelete, input),
  },
  team: {
    search: (input) => invoke(IPC.teamSearch, input),
    mine: () => invoke(IPC.teamMine),
    transfer: (input) => invoke(IPC.teamTransfer, input),
    join: (input) => invoke(IPC.teamJoin, input),
    cancelJoin: () => invoke(IPC.teamJoinCancel),
    approveRequest: (input) => invoke(IPC.teamRequestApprove, input),
    rejectRequest: (input) => invoke(IPC.teamRequestReject, input),
    requestCount: () => invoke(IPC.teamRequestCount),
    leave: (input) => invoke(IPC.teamLeave, input),
    create: (input) => invoke(IPC.teamCreate, input),
    update: (input) => invoke(IPC.teamUpdate, input),
    assignWelfareManager: (input) => invoke(IPC.teamWelfareManager, input),
    assignAssetManager: (input) => invoke(IPC.teamAssetManager, input),
    assignParkingManager: (input) => invoke(IPC.teamParkingManager, input),
    assignWeeklyReportManager: (input) => invoke(IPC.teamWeeklyReportManager, input),
  },
  welfare: {
    overview: () => invoke(IPC.welfareOverview),
    account: () => invoke(IPC.welfareAccount),
    verify: (input) => invoke(IPC.welfareVerify, input),
    unverify: () => invoke(IPC.welfareUnverify),
    transactions: (input) => invoke(IPC.welfareTransactions, input),
    ackTransactions: () => invoke(IPC.welfareTransactionsAck),
    summary: () => invoke(IPC.welfareSummary),
    calendar: (input) => invoke(IPC.welfareCalendar, input),
    capture: (input) => invoke(IPC.welfareCapture, input),
    captureImage: (input) => invoke(IPC.welfareCaptureImage, input),
    signCapture: (input) => invoke(IPC.welfareCaptureSign, input),
    alarms: () => invoke(IPC.welfareAlarmsGet),
    setAlarms: (input) => invoke(IPC.welfareAlarmsSet, input),
    adminMembers: () => invoke(IPC.welfareAdminMembers),
    setPrevBalance: (input) => invoke(IPC.welfareAdminPrevBalance, input),
    zeroPrevBalances: () => invoke(IPC.welfareAdminZeroPrevBalances),
    adminCredit: () => invoke(IPC.welfareAdminCreditGet),
    setAdminCredit: (input) => invoke(IPC.welfareAdminCreditSet, input),
    collectStatus: () => invoke(IPC.welfareAdminCollectStatus),
    slack: () => invoke(IPC.welfareAdminSlackGet),
    setSlackToken: (input) => invoke(IPC.welfareAdminSlackSet, input),
    clearSlackToken: () => invoke(IPC.welfareAdminSlackClear),
    ledgerStatus: (input) => invoke(IPC.welfareLedgerStatus, input),
    ...createCollectionAdminApi(invoke, WELFARE_COLLECTION_CHANNELS),
    collectionMember: (input) => invoke(IPC.welfareAdminCollectionMember, input),
    downloadLedger: (input) => invoke(IPC.welfareLedgerDownload, input),
    notifyChanged: () => send(IPC.welfareNotifyChanged),
    onChanged: (listener) => subscribe<undefined>(IPC.welfareChanged, () => listener()),
  },
  assets: createAssetsApi({ invoke, send, subscribe }),
  weeklyReport: createWeeklyReportApi({ invoke, send, subscribe }),
  parking: createParkingApi({ invoke, subscribe }),
  teamSpace: createTeamSpaceApi({ invoke, subscribe }),
  holidays: createHolidaysApi({ invoke, subscribe }),
  support: createSupportApi({ invoke, subscribe }),
  operator: createOperatorApi({ invoke }),
  asana: {
    overview: () => invoke(IPC.asanaOverview),
    account: () => invoke(IPC.asanaAccount),
    verify: (input) => invoke(IPC.asanaVerify, input),
    unlink: () => invoke(IPC.asanaUnlink),
    day: (input) => invoke(IPC.asanaDay, input),
    mine: () => invoke(IPC.asanaMine),
    news: () => invoke(IPC.asanaNews),
    seen: (input) => invoke(IPC.asanaSeen, input),
    people: () => invoke(IPC.asanaPeople),
    create: (input) => invoke(IPC.asanaCreate, input),
    update: (input) => invoke(IPC.asanaUpdate, input),
    remove: (input) => invoke(IPC.asanaDelete, input),
    repeatCheck: (input) => invoke(IPC.asanaRepeatCheck, input),
    createRepeat: (input) => invoke(IPC.asanaCreateRepeat, input),
    openTokenPage: () => send(IPC.asanaOpenTokenPage),
    onChanged: (listener) => subscribe<undefined>(IPC.asanaChanged, () => listener()),
  },
  mailplug: {
    overview: () => invoke(IPC.mailplugOverview),
    account: () => invoke(IPC.mailplugAccount),
    login: () => invoke(IPC.mailplugLogin),
    cancelLogin: () => invoke(IPC.mailplugLoginCancel),
    finishLogin: () => invoke(IPC.mailplugLoginFinish),
    unlink: () => invoke(IPC.mailplugUnlink),
    status: (input) => invoke(IPC.mailplugStatus, input),
    docs: (input) => invoke(IPC.mailplugDocs, input),
    people: () => invoke(IPC.mailplugPeople),
    line: () => invoke(IPC.mailplugLineGet),
    saveLine: (input) => invoke(IPC.mailplugLineSet, input),
    apply: (input) => invoke(IPC.mailplugApply, input),
    withdraw: (input) => invoke(IPC.mailplugWithdraw, input),
    onChanged: (listener) => subscribe<undefined>(IPC.mailplugChanged, () => listener()),
  },
  menu: {
    prefs: () => invoke(IPC.menuPrefsGet),
    setPrefs: (input) => invoke(IPC.menuPrefsSet, input),
    onPrefsChanged: (listener) => subscribe(IPC.menuPrefsChanged, listener),
  },
  pet: {
    setInteractive: (interactive) => send(IPC.petSetInteractive, interactive),
    dragStart: () => send(IPC.petDragStart),
    dragMove: () => send(IPC.petDragMove),
    dragEnd: () => send(IPC.petDragEnd),
    openPanel: (route) => send(IPC.petOpenPanel, route),
    hide: () => send(IPC.petHide),
    ready: () => invoke(IPC.petReady),
    onVisibility: (listener) => subscribe(IPC.petVisibility, listener),
    animationDone: (seq) => send(IPC.petAnimationDone, seq),
    bubbleSide: () => invoke(IPC.petBubbleSide),
    onBubbleSide: (listener) => subscribe(IPC.petBubbleSideChanged, listener),
    menuOpen: (chips) => invoke(IPC.petMenuOpen, chips),
    menuClose: () => send(IPC.petMenuClose),
    onMenuSide: (listener) => subscribe(IPC.petMenuSideChanged, listener),
    zoom: () => invoke(IPC.petZoom),
    onZoom: (listener) => subscribe(IPC.petZoomChanged, listener),
    pins: () => invoke(IPC.petPin),
    onPins: (listener) => subscribe(IPC.petPinChanged, listener),
    rememberMenuLevel: (level) => send(IPC.petPinMenuLevel, level),
    cut: () => invoke(IPC.petCut),
    onCut: (listener) => subscribe(IPC.petCutChanged, listener),
    onPanelHidden: (listener) => subscribe(IPC.petPanelHidden, () => listener()),
    onTold: (listener) => subscribe(IPC.petTold, listener),
  },
  panel: {
    close: () => send(IPC.panelClose),
    getRoute: () => invoke(IPC.panelGetRoute),
    onNavigate: (listener) => subscribe(IPC.panelNavigate, listener),
    fitHeight: (height) => send(IPC.panelFitHeight, height),
    setViewer: (on) => send(IPC.panelSetViewer, on),
    tellPet: (text) => send(IPC.petTell, text),
  },
  clipboard: {
    copy: (text) => invoke(IPC.clipboardCopy, text),
  },
};

contextBridge.exposeInMainWorld('deeri', api);
