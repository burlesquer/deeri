import { randomUUID } from 'node:crypto';
import {
  PARKING_LIMITS,
  parkingMemo,
  type ParkingApproveRequest,
  type ParkingCouponDto,
  type ParkingListState,
  type ParkingRejectRequest,
  type ParkingRequestCreate,
  type ParkingRequestDto,
  type ParkingRequestPage,
} from '@deeri/shared';
import { inTransaction, type Db } from '../../db/connection.js';
import type { Clock } from '../../lib/clock.js';
import { AppError } from '../../lib/errors.js';
import type { UserRecord } from '../auth/userRepository.js';
import { managerOf, memberOf, toIso } from './access.js';
import type { ParkingAccountRepository } from './accountRepository.js';
import type {
  PageWindow,
  ParkingDecision,
  ParkingRequestRecord,
  ParkingRequestRepository,
} from './requestRepository.js';

export interface ParkingRequestService {
  /**
   * verified가 아니면 PARKING_NOT_VERIFIED, 현황에 없는 할인권이면 PARKING_COUPON_UNKNOWN,
   * 남은 수량보다 많이 신청하면 VALIDATION, 대기가 꽉 찼으면 PARKING_REQUEST_LIMIT
   */
  create(user: UserRecord, input: ParkingRequestCreate): ParkingRequestDto;
  /** 내 신청, 새것부터. 돌려준 쪽에 있는 신청은 본 것이 된다(돌려주는 seen은 보기 전 값이다). */
  mine(user: UserRecord, page: number): ParkingRequestPage;
  /** 내 대기 신청만 지운다. 없거나 남의 것이거나 이미 처리됐으면 PARKING_REQUEST_NOT_FOUND, 적용 중이면 PARKING_REQUEST_APPLYING */
  cancel(user: UserRecord, requestId: string): { ok: true };
  /** 주차 관리자: 팀의 신청 */
  list(user: UserRecord, query: { state: ParkingListState; page: number }): ParkingRequestPage;
  /** 주차 관리자: 팀의 신청 한 건(상태와 상관없이). 없거나 다른 팀의 것이면 PARKING_REQUEST_NOT_FOUND. seen은 건드리지 않는다. */
  item(user: UserRecord, requestId: string): ParkingRequestDto;
  /**
   * 주차 관리자: 아이파킹에 적용하기 전에 신청을 '적용 중'으로 잡는다.
   * 대기 중이 아니면 PARKING_REQUEST_CLOSED, 이미 잡혀 있으면(잡은 사람이 자신이어도) PARKING_REQUEST_APPLYING
   */
  claim(user: UserRecord, requestId: string): ParkingRequestDto;
  /** 주차 관리자(잡은 사람이 아니어도 된다): 표시를 지운다. 표시가 없던 대기 신청은 그대로 돌려준다. 대기 중이 아니면 PARKING_REQUEST_CLOSED */
  release(user: UserRecord, requestId: string): ParkingRequestDto;
  /**
   * 주차 관리자: 다른 팀의 신청이면 PARKING_REQUEST_NOT_FOUND, 대기 중이 아니면 PARKING_REQUEST_CLOSED.
   * 승인은 '적용 중'인 신청에만 된다(아니면 VALIDATION). 반려는 '적용 중'이면 PARKING_REQUEST_APPLYING
   */
  approve(user: UserRecord, input: ParkingApproveRequest): ParkingRequestDto;
  reject(user: UserRecord, input: ParkingRejectRequest): ParkingRequestDto;
  /**
   * 주차 관리자: 아이파킹에서 할인권을 취소하기 전에 승인된 신청을 '취소 중'으로 잡는다.
   * 승인 상태가 아니면 PARKING_REQUEST_CLOSED, 이미 잡혀 있으면 PARKING_REQUEST_APPLYING
   */
  claimRevoke(user: UserRecord, requestId: string): ParkingRequestDto;
  /** 주차 관리자: '취소 중' 표시를 지운다. 표시가 없던 승인 신청은 그대로 돌려준다. 승인 상태가 아니면 PARKING_REQUEST_CLOSED */
  releaseRevoke(user: UserRecord, requestId: string): ParkingRequestDto;
  /** 주차 관리자: '취소 중'인 신청을 revoked로 바꾼다. 표시가 없는 승인 신청이면 VALIDATION, 승인 상태가 아니면 PARKING_REQUEST_CLOSED */
  revoke(user: UserRecord, requestId: string): ParkingRequestDto;
}

interface Deps {
  db: Db;
  accounts: ParkingAccountRepository;
  requests: ParkingRequestRepository;
  clock: Clock;
}

const PAGE_SIZE = PARKING_LIMITS.pageSize;
const OVER_REMAINING = '남은 할인권보다 많이 신청할 수 없습니다.';
const CLAIM_FIRST = '할인권 적용을 시작한 신청만 승인할 수 있습니다.';

const REVOKE_CLAIM_FIRST = '적용 취소를 시작한 신청만 취소 처리할 수 있습니다.';

const isRevoking = (record: ParkingRequestRecord): boolean =>
  record.state === 'approved' && record.revokingSince !== null;

const isApplying = (record: ParkingRequestRecord): boolean =>
  record.state === 'pending' && record.applyingSince !== null;

function toDto(record: ParkingRequestRecord): ParkingRequestDto {
  return {
    id: record.id,
    requester: record.requester,
    carNumber: record.carNumber,
    couponKey: record.couponKey,
    couponName: record.couponName,
    count: record.count,
    department: record.department,
    userName: record.userName,
    company: record.company,
    reason: record.reason,
    memo: record.memo,
    state: record.state,
    rejectReason: record.rejectReason,
    appliedCarNumber: record.appliedCarNumber,
    createdAt: toIso(record.createdAt),
    decidedAt: record.decidedAt === null ? null : toIso(record.decidedAt),
    decidedBy: record.decidedBy,
    seen: record.seen,
    applying: isApplying(record),
    revoking: isRevoking(record),
    revokedAt: record.revokedAt === null ? null : toIso(record.revokedAt),
    revokedBy: record.revokedBy,
  };
}

/** 범위를 벗어난 쪽 번호는 마지막 쪽으로 맞춘다. */
function pageOf(
  total: number,
  requestedPage: number,
  load: (window: PageWindow) => ParkingRequestRecord[],
): ParkingRequestPage {
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(requestedPage, pageCount);
  const items = load({ limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE }).map(toDto);
  return { items, total, page, pageSize: PAGE_SIZE, pageCount };
}

export function createParkingRequestService(deps: Deps): ParkingRequestService {
  const { db, accounts, requests, clock } = deps;

  const reload = (requestId: string): ParkingRequestDto => {
    const record = requests.findById(requestId);
    if (!record) throw new AppError('PARKING_REQUEST_NOT_FOUND');
    return toDto(record);
  };

  /** 지금 현황에 있는 할인권. 인증이 풀렸거나 현황에 없으면 신청할 수 없다. */
  const couponOf = (teamId: string, couponKey: string): ParkingCouponDto => {
    const account = accounts.find(teamId);
    if (account?.state !== 'verified') throw new AppError('PARKING_NOT_VERIFIED');
    const coupon = account.coupons.find((candidate) => candidate.key === couponKey);
    if (!coupon) throw new AppError('PARKING_COUPON_UNKNOWN');
    return coupon;
  };

  /** 그 팀의 신청. 다른 팀의 신청은 없는 것과 똑같이 보인다. */
  const teamRequest = (teamId: string, requestId: string): ParkingRequestRecord => {
    const record = requests.findById(requestId);
    if (!record || record.teamId !== teamId) throw new AppError('PARKING_REQUEST_NOT_FOUND');
    return record;
  };

  /** 그 팀의 대기 중인 신청 */
  const pendingRequest = (teamId: string, requestId: string): ParkingRequestRecord => {
    const record = teamRequest(teamId, requestId);
    if (record.state !== 'pending') throw new AppError('PARKING_REQUEST_CLOSED');
    return record;
  };

  /** 그 팀의 승인된(아직 취소되지 않은) 신청 */
  const approvedRequest = (teamId: string, requestId: string): ParkingRequestRecord => {
    const record = teamRequest(teamId, requestId);
    if (record.state !== 'approved') throw new AppError('PARKING_REQUEST_CLOSED');
    return record;
  };

  /** 주차 관리자가 대기 중인 자기 팀 신청을 처리한다. 승인은 잡아 둔 신청에만, 반려는 잡히지 않은 신청에만 된다. */
  const decide = (user: UserRecord, requestId: string, decision: ParkingDecision): ParkingRequestDto => {
    const { teamId } = managerOf(user);
    inTransaction(db, () => {
      const record = pendingRequest(teamId, requestId);
      if (decision.state === 'approved' && !isApplying(record)) throw new AppError('VALIDATION', CLAIM_FIRST);
      if (decision.state === 'rejected' && isApplying(record)) throw new AppError('PARKING_REQUEST_APPLYING');
      requests.decide(record.id, decision, { userId: user.id, at: clock() });
    });
    return reload(requestId);
  };

  return {
    create(user, input) {
      const { teamId } = memberOf(user);
      const id = randomUUID();
      inTransaction(db, () => {
        const coupon = couponOf(teamId, input.couponKey);
        // 남은 수량을 모르면(null) 막지 않는다.
        if (coupon.remaining !== null && input.count > coupon.remaining) {
          throw new AppError('VALIDATION', OVER_REMAINING);
        }
        if (requests.countPendingByRequester(user.id) >= PARKING_LIMITS.pendingPerUserMax) {
          throw new AppError('PARKING_REQUEST_LIMIT');
        }
        requests.insert({
          id,
          teamId,
          requesterId: user.id,
          carNumber: input.carNumber,
          couponKey: input.couponKey,
          couponName: coupon.name,
          count: input.count,
          department: input.department,
          userName: input.userName,
          company: input.company,
          reason: input.reason,
          memo: parkingMemo(input),
          createdAt: clock(),
        });
      });
      return reload(id);
    },

    mine(user, page) {
      memberOf(user);
      return inTransaction(db, () => {
        const result = pageOf(requests.countByRequester(user.id), page, (window) =>
          requests.listByRequester(user.id, window),
        );
        requests.markSeen(result.items.map((item) => item.id));
        return result;
      });
    },

    cancel(user, requestId) {
      const { teamId } = memberOf(user);
      inTransaction(db, () => {
        const record = requests.findById(requestId);
        const isMinePending =
          record?.teamId === teamId && record.requester.id === user.id && record.state === 'pending';
        if (!record || !isMinePending) throw new AppError('PARKING_REQUEST_NOT_FOUND');
        if (isApplying(record)) throw new AppError('PARKING_REQUEST_APPLYING');
        requests.delete(record.id);
      });
      return { ok: true };
    },

    list(user, { state, page }) {
      const { teamId } = managerOf(user);
      return pageOf(requests.countByTeam(teamId, state), page, (window) =>
        requests.listByTeam(teamId, state, window),
      );
    },

    item(user, requestId) {
      const { teamId } = managerOf(user);
      return toDto(teamRequest(teamId, requestId));
    },

    claim(user, requestId) {
      const { teamId } = managerOf(user);
      inTransaction(db, () => {
        if (requests.claim(requestId, teamId, { userId: user.id, at: clock() })) return;
        // 잡지 못했다: 없는 신청인지, 이미 처리됐는지, 누가 잡아 뒀는지 가려 준다.
        pendingRequest(teamId, requestId);
        throw new AppError('PARKING_REQUEST_APPLYING');
      });
      return reload(requestId);
    },

    release(user, requestId) {
      const { teamId } = managerOf(user);
      inTransaction(db, () => requests.release(pendingRequest(teamId, requestId).id));
      return reload(requestId);
    },

    claimRevoke(user, requestId) {
      const { teamId } = managerOf(user);
      inTransaction(db, () => {
        if (requests.claimRevoke(requestId, teamId, { userId: user.id, at: clock() })) return;
        approvedRequest(teamId, requestId);
        throw new AppError('PARKING_REQUEST_APPLYING');
      });
      return reload(requestId);
    },

    releaseRevoke(user, requestId) {
      const { teamId } = managerOf(user);
      inTransaction(db, () => requests.releaseRevoke(approvedRequest(teamId, requestId).id));
      return reload(requestId);
    },

    revoke(user, requestId) {
      const { teamId } = managerOf(user);
      inTransaction(db, () => {
        const record = approvedRequest(teamId, requestId);
        if (!isRevoking(record)) throw new AppError('VALIDATION', REVOKE_CLAIM_FIRST);
        requests.revoke(record.id, { userId: user.id, at: clock() });
      });
      return reload(requestId);
    },

    approve: (user, { id, appliedCarNumber }) => decide(user, id, { state: 'approved', appliedCarNumber }),

    reject: (user, { id, reason }) => decide(user, id, { state: 'rejected', rejectReason: reason }),
  };
}
