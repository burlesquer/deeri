import { IPC } from '../common/ipc';
import type { TeamSpaceApi } from '../common/team-space-api';
import type { AssetsBridge } from './assets';

/** `window.deeri.teamSpace`. preload/index.ts가 길어지지 않게 따로 둔다. 정해진 채널만 부른다. */
export function createTeamSpaceApi({ invoke, subscribe }: Omit<AssetsBridge, 'send'>): TeamSpaceApi {
  return {
    overview: () => invoke(IPC.teamSpaceOverview),
    posts: (input) => invoke(IPC.teamSpacePosts, input),
    post: (input) => invoke(IPC.teamSpacePost, input),
    createPost: (input) => invoke(IPC.teamSpacePostCreate, input),
    updatePost: (input) => invoke(IPC.teamSpacePostUpdate, input),
    removePost: (input) => invoke(IPC.teamSpacePostDelete, input),
    addComment: (input) => invoke(IPC.teamSpaceCommentCreate, input),
    removeComment: (input) => invoke(IPC.teamSpaceCommentDelete, input),
    month: (input) => invoke(IPC.teamSpaceScheduleMonth, input),
    createEntry: (input) => invoke(IPC.teamSpaceScheduleCreate, input),
    updateEntry: (input) => invoke(IPC.teamSpaceScheduleUpdate, input),
    removeEntry: (input) => invoke(IPC.teamSpaceScheduleDelete, input),
    markScheduleSeen: () => invoke(IPC.teamSpaceScheduleSeen),
    onChanged: (listener) => subscribe<undefined>(IPC.teamSpaceChanged, () => listener()),
  };
}
