import type {
  ParkingAccountPush,
  ParkingAdminQuery,
  ParkingApproveRequest,
  ParkingMineQuery,
  ParkingRejectRequest,
  ParkingRequestCreate,
  ParkingRequestRef,
} from '@deeri/shared';
import type { ApiClient } from './client';
import { doneSchema } from './dto';
import {
  parkingOverviewDtoSchema,
  parkingRequestDtoSchema,
  parkingRequestPageSchema,
  parkingStatusDtoSchema,
} from './parking-dto';

/** 주차 엔드포인트. 목록은 @deeri/shared parking.ts 맨 위의 문서 주석을 따른다. */
export function createParkingEndpoints(client: ApiClient) {
  const status = { schema: parkingStatusDtoSchema, auth: true } as const;
  const request = { schema: parkingRequestDtoSchema, auth: true } as const;
  const page = { schema: parkingRequestPageSchema, auth: true } as const;

  return {
    parkingOverview: () =>
      client.request({ method: 'GET', path: '/parking/overview', schema: parkingOverviewDtoSchema, auth: true }),
    parkingStatus: () => client.request({ method: 'GET', path: '/parking/status', ...status }),
    parkingPushAccount: (body: ParkingAccountPush) =>
      client.request({ method: 'PUT', path: '/parking/account', body, ...status }),
    parkingExpireAccount: () => client.request({ method: 'POST', path: '/parking/account/expire', ...status }),
    parkingClearAccount: () => client.request({ method: 'DELETE', path: '/parking/account', ...status }),
    parkingCreateRequest: (body: ParkingRequestCreate) =>
      client.request({ method: 'POST', path: '/parking/requests', body, ...request }),
    parkingMyRequests: ({ page: number }: ParkingMineQuery) =>
      client.request({ method: 'GET', path: '/parking/requests/mine', query: { page: String(number) }, ...page }),
    parkingCancelRequest: (body: ParkingRequestRef) =>
      client.request({ method: 'POST', path: '/parking/requests/cancel', body, schema: doneSchema, auth: true }),
    parkingRequests: ({ state, page: number }: ParkingAdminQuery) =>
      client.request({ method: 'GET', path: '/parking/requests', query: { state, page: String(number) }, ...page }),
    parkingRequest: ({ id }: ParkingRequestRef) =>
      client.request({ method: 'GET', path: '/parking/requests/item', query: { id }, ...request }),
    parkingClaim: (body: ParkingRequestRef) =>
      client.request({ method: 'POST', path: '/parking/requests/claim', body, ...request }),
    parkingRelease: (body: ParkingRequestRef) =>
      client.request({ method: 'POST', path: '/parking/requests/release', body, ...request }),
    parkingApprove: (body: ParkingApproveRequest) =>
      client.request({ method: 'POST', path: '/parking/requests/approve', body, ...request }),
    parkingRevokeClaim: (body: ParkingRequestRef) =>
      client.request({ method: 'POST', path: '/parking/requests/revoke/claim', body, ...request }),
    parkingRevokeRelease: (body: ParkingRequestRef) =>
      client.request({ method: 'POST', path: '/parking/requests/revoke/release', body, ...request }),
    parkingRevoke: (body: ParkingRequestRef) =>
      client.request({ method: 'POST', path: '/parking/requests/revoke', body, ...request }),
    parkingReject: (body: ParkingRejectRequest) =>
      client.request({ method: 'POST', path: '/parking/requests/reject', body, ...request }),
  };
}
