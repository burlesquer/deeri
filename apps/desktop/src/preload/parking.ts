import { IPC, type IpcChannel } from '../common/ipc';
import type { ParkingApi } from '../common/parking-api';

export interface ParkingBridge {
  invoke: <T>(channel: IpcChannel, payload?: unknown) => Promise<T>;
  subscribe: <T>(channel: IpcChannel, listener: (value: T) => void) => () => void;
}

/** `window.deeri.parking`. preload/index.ts가 길어지지 않게 따로 둔다. 정해진 채널만 부른다. */
export function createParkingApi({ invoke, subscribe }: ParkingBridge): ParkingApi {
  return {
    overview: () => invoke(IPC.parkingOverview),
    status: (input) => invoke(IPC.parkingStatus, input),
    account: () => invoke(IPC.parkingAccount),
    login: () => invoke(IPC.parkingLogin),
    cancelLogin: () => invoke(IPC.parkingLoginCancel),
    finishLogin: () => invoke(IPC.parkingLoginFinish),
    createRequest: (input) => invoke(IPC.parkingRequestCreate, input),
    myRequests: (input) => invoke(IPC.parkingRequestsMine, input),
    cancelRequest: (input) => invoke(IPC.parkingRequestCancel, input),
    requests: (input) => invoke(IPC.parkingRequestsAdmin, input),
    cars: (input) => invoke(IPC.parkingCars, input),
    approve: (input) => invoke(IPC.parkingApprove, input),
    reject: (input) => invoke(IPC.parkingReject, input),
    recordApplied: (input) => invoke(IPC.parkingRecordApplied, input),
    releaseApplying: (input) => invoke(IPC.parkingReleaseApplying, input),
    revoke: (input) => invoke(IPC.parkingRevoke, input),
    recordRevoked: (input) => invoke(IPC.parkingRecordRevoked, input),
    releaseRevoking: (input) => invoke(IPC.parkingReleaseRevoking, input),
    onChanged: (listener) => subscribe<undefined>(IPC.parkingChanged, () => listener()),
  };
}
