import type {
  AccountDeleteRequest,
  AdminTransferRequest,
  AssetManagerAssignRequest,
  ParkingManagerAssignRequest,
  CharacterUpdateRequest,
  JoinDecisionRequest,
  LoginIdCheckRequest,
  LoginRequest,
  PasswordChangeRequest,
  PasswordResetRequest,
  ProfileUpdateRequest,
  SignupRequest,
  TeamCreateRequest,
  TeamUpdateRequest,
  TeamJoinRequest,
  TeamLeaveRequest,
  VerificationConfirm,
  VerificationRequest,
  WeeklyReportManagerAssignRequest,
} from '@deeri/shared';
import type { TeamSearchInput } from '../../common/payloads';
import { createAsanaMeetingEndpoints } from './asana-meetings-endpoints';
import { createAssetEndpoints } from './assets-endpoints';
import { createWeeklyReportEndpoints } from './weekly-report-endpoints';
import { createParkingEndpoints } from './parking-endpoints';
import { createHolidayEndpoints } from './holidays-endpoints';
import { createOperatorEndpoints } from './operator-endpoints';
import { createTeamSpaceEndpoints } from './team-space-endpoints';
import type { ApiClient } from './client';
import {
  doneSchema,
  loginIdAvailabilitySchema,
  sessionResultSchema,
  teamDtoSchema,
  teamSearchResultSchema,
  userDtoSchema,
  verificationConfirmResultSchema,
  verificationRequestResultSchema,
} from './dto';
import { createWelfareEndpoints } from './welfare-endpoints';

/** 엔드포인트 목록은 @deeri/shared api.ts의 문서 주석을 따른다. */
export function createEndpoints(client: ApiClient) {
  return {
    requestVerification: (body: VerificationRequest) =>
      client.request({
        method: 'POST',
        path: '/auth/verification/request',
        body,
        schema: verificationRequestResultSchema,
      }),
    confirmVerification: (body: VerificationConfirm) =>
      client.request({
        method: 'POST',
        path: '/auth/verification/confirm',
        body,
        schema: verificationConfirmResultSchema,
      }),
    checkLoginId: (body: LoginIdCheckRequest) =>
      client.request({
        method: 'POST',
        path: '/auth/login-id/check',
        body,
        schema: loginIdAvailabilitySchema,
      }),
    signup: (body: SignupRequest) =>
      client.request({ method: 'POST', path: '/auth/signup', body, schema: sessionResultSchema }),
    login: (body: LoginRequest) =>
      client.request({ method: 'POST', path: '/auth/login', body, schema: sessionResultSchema }),
    logout: () =>
      client.request({ method: 'POST', path: '/auth/logout', schema: doneSchema, auth: true }),
    resetPassword: (body: PasswordResetRequest) =>
      client.request({ method: 'POST', path: '/auth/password/reset', body, schema: doneSchema }),
    me: () => client.request({ method: 'GET', path: '/me', schema: userDtoSchema, auth: true }),
    updateCharacter: (body: CharacterUpdateRequest) =>
      client.request({
        method: 'PUT',
        path: '/me/character',
        body,
        schema: userDtoSchema,
        auth: true,
      }),
    updateProfile: (body: ProfileUpdateRequest) =>
      client.request({ method: 'PUT', path: '/me/profile', body, schema: userDtoSchema, auth: true }),
    changePassword: (body: PasswordChangeRequest) =>
      client.request({ method: 'PUT', path: '/me/password', body, schema: doneSchema, auth: true }),
    deleteAccount: (body: AccountDeleteRequest) =>
      client.request({ method: 'POST', path: '/me/delete', body, schema: doneSchema, auth: true }),
    searchTeams: ({ q, page }: TeamSearchInput) =>
      client.request({
        method: 'GET',
        path: '/teams/search',
        query: { q, page: String(page) },
        schema: teamSearchResultSchema,
        auth: true,
      }),
    myTeam: () =>
      client.request({ method: 'GET', path: '/teams/mine', schema: teamDtoSchema, auth: true }),
    joinTeam: (body: TeamJoinRequest) =>
      client.request({ method: 'POST', path: '/teams/join', body, schema: userDtoSchema, auth: true }),
    cancelJoin: () =>
      client.request({ method: 'POST', path: '/teams/join/cancel', schema: userDtoSchema, auth: true }),
    approveJoinRequest: (body: JoinDecisionRequest) =>
      client.request({
        method: 'POST',
        path: '/teams/mine/requests/approve',
        body,
        schema: teamDtoSchema,
        auth: true,
      }),
    rejectJoinRequest: (body: JoinDecisionRequest) =>
      client.request({
        method: 'POST',
        path: '/teams/mine/requests/reject',
        body,
        schema: teamDtoSchema,
        auth: true,
      }),
    leaveTeam: (body: TeamLeaveRequest) =>
      client.request({ method: 'POST', path: '/teams/mine/leave', body, schema: userDtoSchema, auth: true }),
    createTeam: (body: TeamCreateRequest) =>
      client.request({ method: 'POST', path: '/teams/create', body, schema: teamDtoSchema, auth: true }),
    /** 부서명·팀명 고치기. 팀 관리자만 할 수 있다. */
    updateTeam: (body: TeamUpdateRequest) =>
      client.request({ method: 'PUT', path: '/teams/mine', body, schema: teamDtoSchema, auth: true }),
    transferAdmin: (body: AdminTransferRequest) =>
      client.request({
        method: 'POST',
        path: '/teams/mine/transfer',
        body,
        schema: teamDtoSchema,
        auth: true,
      }),
    /** 자산 관리자 지정. 팀 관리자만 할 수 있고, 바뀐 팀을 돌려준다. */
    assignAssetManager: (body: AssetManagerAssignRequest) =>
      client.request({
        method: 'POST',
        path: '/teams/mine/asset-manager',
        body,
        schema: teamDtoSchema,
        auth: true,
      }),
    /** 주차 관리자 지정. 팀 관리자만 할 수 있고, 바뀐 팀을 돌려준다. */
    assignParkingManager: (body: ParkingManagerAssignRequest) =>
      client.request({
        method: 'POST',
        path: '/teams/mine/parking-manager',
        body,
        schema: teamDtoSchema,
        auth: true,
      }),
    /** 주간보고서 관리자 지정. 팀 관리자만 할 수 있고, 바뀐 팀을 돌려준다. */
    assignWeeklyReportManager: (body: WeeklyReportManagerAssignRequest) =>
      client.request({
        method: 'POST',
        path: '/teams/mine/weekly-report-manager',
        body,
        schema: teamDtoSchema,
        auth: true,
      }),
    ...createWelfareEndpoints(client),
    ...createParkingEndpoints(client),
    ...createAssetEndpoints(client),
    ...createWeeklyReportEndpoints(client),
    ...createTeamSpaceEndpoints(client),
    ...createOperatorEndpoints(client),
    ...createHolidayEndpoints(client),
    ...createAsanaMeetingEndpoints(client),
  };
}

export type Endpoints = ReturnType<typeof createEndpoints>;
