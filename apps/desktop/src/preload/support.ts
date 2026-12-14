import { IPC } from '../common/ipc';
import type { OperatorApi, SupportApi } from '../common/support-api';
import type { AssetsBridge } from './assets';

type Bridge = Omit<AssetsBridge, 'send'>;

/** `window.deeri.support`. preload/index.ts가 길어지지 않게 따로 둔다. 정해진 채널만 부른다. */
export function createSupportApi({ invoke, subscribe }: Bridge): SupportApi {
  return {
    overview: () => invoke(IPC.supportOverview),
    notices: () => invoke(IPC.supportNotices),
    markNoticeSeen: (input) => invoke(IPC.supportNoticeSeen, input),
    feedbackList: (input) => invoke(IPC.supportFeedbackList, input),
    feedbackThread: (input) => invoke(IPC.supportFeedbackThread, input),
    sendFeedback: (input) => invoke(IPC.supportFeedbackSend, input),
    appendFeedback: (input) => invoke(IPC.supportFeedbackAppend, input),
    deleteFeedback: (input) => invoke(IPC.supportFeedbackDelete, input),
    deleteFeedbackMessage: (input) => invoke(IPC.supportFeedbackMessageDelete, input),
    onChanged: (listener) => subscribe<undefined>(IPC.supportChanged, () => listener()),
  };
}

/** `window.deeri.operator` */
export function createOperatorApi({ invoke }: Pick<Bridge, 'invoke'>): OperatorApi {
  return {
    notices: (input) => invoke(IPC.operatorNotices, input),
    createNotice: (input) => invoke(IPC.operatorNoticeCreate, input),
    updateNotice: (input) => invoke(IPC.operatorNoticeUpdate, input),
    withdrawNotice: (input) => invoke(IPC.operatorNoticeWithdraw, input),
    deleteNotice: (input) => invoke(IPC.operatorNoticeDelete, input),
    feedback: (input) => invoke(IPC.operatorFeedback, input),
    feedbackThread: (input) => invoke(IPC.operatorFeedbackThread, input),
    replyFeedback: (input) => invoke(IPC.operatorFeedbackReply, input),
    deleteFeedback: (input) => invoke(IPC.operatorFeedbackDelete, input),
    deleteFeedbackMessage: (input) => invoke(IPC.operatorFeedbackMessageDelete, input),
    status: () => invoke(IPC.operatorStatus),
    teams: (input) => invoke(IPC.operatorTeams, input),
    teamMembers: (input) => invoke(IPC.operatorTeamMembers, input),
  };
}
