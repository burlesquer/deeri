import type { ParkingListState, ParkingPersonDto, ParkingRequestState } from '@deeri/shared';
import type { Db } from '../../db/connection.js';
import { integer, nullableInteger, nullableText, text, type Row } from '../../db/row.js';

/** 신청할 때 적어 두는 값 */
export interface NewParkingRequest {
  id: string;
  teamId: string;
  requesterId: string;
  carNumber: string;
  couponKey: string;
  couponName: string;
  /** 신청한 할인권 횟수 */
  count: number;
  department: string;
  userName: string;
  company: string;
  reason: string;
  memo: string;
  createdAt: number;
}

export interface ParkingRequestRecord extends Omit<NewParkingRequest, 'requesterId'> {
  requester: ParkingPersonDto;
  state: ParkingRequestState;
  rejectReason: string | null;
  appliedCarNumber: string | null;
  decidedAt: number | null;
  /** 승인·반려한 사람. 그 사람이 팀을 떠났으면 null */
  decidedBy: ParkingPersonDto | null;
  seen: boolean;
  /** 주차 관리자가 아이파킹에 적용하려고 잡아 둔 때. 잡혀 있지 않으면 null (대기 중일 때만 값이 있다) */
  applyingSince: number | null;
  /** 주차 관리자가 아이파킹에서 취소하려고 잡아 둔 때. 잡혀 있지 않으면 null (승인 상태일 때만 값이 있다) */
  revokingSince: number | null;
  /** 적용을 취소한 때 (revoked일 때만) */
  revokedAt: number | null;
  /** 적용을 취소한 사람. 그 사람이 팀을 떠났으면 null */
  revokedBy: ParkingPersonDto | null;
}

/** 승인(적용한 차량번호) 또는 반려(사유) */
export type ParkingDecision =
  | { state: 'approved'; appliedCarNumber: string }
  | { state: 'rejected'; rejectReason: string };

export interface PageWindow {
  limit: number;
  offset: number;
}

export interface ParkingRequestRepository {
  findById(id: string): ParkingRequestRecord | null;
  insert(request: NewParkingRequest): void;
  delete(id: string): void;
  /**
   * 그 팀의 대기 중이고 아직 잡히지 않은 신청을 '적용 중'으로 잡는다. 한 번의 UPDATE라 둘이 동시에 잡을 수 없다.
   * 잡았으면 true, 조건에 맞는 행이 없으면 false
   */
  claim(id: string, teamId: string, claimer: { userId: string; at: number }): boolean;
  /** '적용 중' 표시를 지운다. */
  release(id: string): void;
  /** claim과 같은 방식으로, 그 팀의 승인된 신청을 '취소 중'으로 잡는다. */
  claimRevoke(id: string, teamId: string, claimer: { userId: string; at: number }): boolean;
  /** '취소 중' 표시를 지운다. */
  releaseRevoke(id: string): void;
  /** '취소 중'인 신청을 revoked로 바꾼다. 표시는 지워지고, 낸 사람에게는 아직 안 본 것(seen = 0)이 된다. */
  revoke(id: string, revoker: { userId: string; at: number }): void;
  /** 대기 중인 신청을 처리한다. '적용 중' 표시는 지워지고, 낸 사람에게는 아직 안 본 것(seen = 0)이 된다. */
  decide(id: string, decision: ParkingDecision, decider: { userId: string; at: number }): void;

  countByRequester(userId: string): number;
  /** 그 사람의 신청, 새것부터 */
  listByRequester(userId: string, page: PageWindow): ParkingRequestRecord[];
  countPendingByRequester(userId: string): number;
  /** 승인·반려됐는데 그 사람이 아직 보지 않은 신청 수 */
  countUnseen(userId: string): number;
  /** 이 신청들을 낸 사람이 본 것으로 표시한다. */
  markSeen(ids: readonly string[]): void;

  countByTeam(teamId: string, state: ParkingListState): number;
  /** pending은 오래된 것부터, done(승인·반려·적용 취소)은 마지막으로 처리한 때(취소했으면 취소한 때)가 새것부터 */
  listByTeam(teamId: string, state: ParkingListState, page: PageWindow): ParkingRequestRecord[];

  /** 팀을 떠나는 사람: 그 사람의 신청을 지우고, 그 사람이 처리했거나(승인·반려·적용 취소) 잡아 둔 신청에서는 이름을 뗀다(표시는 남는다). */
  removeUser(userId: string, teamId: string): void;
  removeTeam(teamId: string): void;
}

const SELECT_REQUEST = `
  SELECT p.*, r.nickname AS requester_nickname, r.name AS requester_name,
         d.nickname AS decider_nickname, d.name AS decider_name,
         v.nickname AS revoker_nickname, v.name AS revoker_name
  FROM parking_requests p
  JOIN users r ON r.id = p.requester_user_id
  LEFT JOIN users d ON d.id = p.decided_by_user_id
  LEFT JOIN users v ON v.id = p.revoked_by_user_id`;

/** 목록 조건과 순서. 값이 아니라 고정된 SQL 조각이다. */
const TEAM_LISTS: Readonly<Record<ParkingListState, { where: string; order: string }>> = {
  pending: { where: `p.state = 'pending'`, order: 'p.created_at ASC, p.rowid ASC' },
  done: { where: `p.state <> 'pending'`, order: 'COALESCE(p.revoked_at, p.decided_at) DESC, p.rowid DESC' },
};

function toState(value: string): ParkingRequestState {
  if (value !== 'pending' && value !== 'approved' && value !== 'rejected' && value !== 'revoked') {
    throw new TypeError(`Unknown parking request state ${value}`);
  }
  return value;
}

/** 신청에 적힌 사람(decider: 승인·반려한 사람, revoker: 적용을 취소한 사람). 비어 있으면 null */
function personOf(row: Row, idColumn: string, prefix: 'decider' | 'revoker'): ParkingPersonDto | null {
  const id = nullableText(row, idColumn);
  if (id === null) return null;
  return { id, nickname: text(row, `${prefix}_nickname`), name: nullableText(row, `${prefix}_name`) };
}

function toRecord(row: Row): ParkingRequestRecord {
  return {
    id: text(row, 'id'),
    teamId: text(row, 'team_id'),
    requester: {
      id: text(row, 'requester_user_id'),
      nickname: text(row, 'requester_nickname'),
      name: nullableText(row, 'requester_name'),
    },
    carNumber: text(row, 'car_number'),
    couponKey: text(row, 'coupon_key'),
    couponName: text(row, 'coupon_name'),
    count: integer(row, 'count'),
    department: text(row, 'department'),
    userName: text(row, 'user_name'),
    company: text(row, 'company'),
    reason: text(row, 'reason'),
    memo: text(row, 'memo'),
    state: toState(text(row, 'state')),
    rejectReason: nullableText(row, 'reject_reason'),
    appliedCarNumber: nullableText(row, 'applied_car_number'),
    createdAt: integer(row, 'created_at'),
    decidedAt: nullableInteger(row, 'decided_at'),
    decidedBy: personOf(row, 'decided_by_user_id', 'decider'),
    seen: integer(row, 'seen') === 1,
    applyingSince: nullableInteger(row, 'applying_since'),
    revokingSince: nullableInteger(row, 'revoking_since'),
    revokedAt: nullableInteger(row, 'revoked_at'),
    revokedBy: personOf(row, 'revoked_by_user_id', 'revoker'),
  };
}

/** 신청을 처리했거나 잡아 둔 사람을 가리키는 칸. 그 사람이 팀을 떠나면 비운다. */
const PERSON_COLUMNS = [
  'decided_by_user_id',
  'applying_by_user_id',
  'revoking_by_user_id',
  'revoked_by_user_id',
] as const;

const count = (row: Row | undefined): number => (row ? integer(row, 'n') : 0);

export function createParkingRequestRepository(db: Db): ParkingRequestRepository {
  const countWhere = (where: string, ...params: string[]): number =>
    count(db.prepare(`SELECT COUNT(*) AS n FROM parking_requests p WHERE ${where}`).get(...params));

  return {
    findById: (id) => {
      const row = db.prepare(`${SELECT_REQUEST} WHERE p.id = ?`).get(id);
      return row ? toRecord(row) : null;
    },

    insert: (request) => {
      db.prepare(
        `INSERT INTO parking_requests (id, team_id, requester_user_id, car_number, coupon_key, coupon_name,
                                       department, user_name, company, reason, memo, state, created_at, seen, count)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, 1, ?)`,
      ).run(
        request.id,
        request.teamId,
        request.requesterId,
        request.carNumber,
        request.couponKey,
        request.couponName,
        request.department,
        request.userName,
        request.company,
        request.reason,
        request.memo,
        request.createdAt,
        request.count,
      );
    },

    delete: (id) => {
      db.prepare('DELETE FROM parking_requests WHERE id = ?').run(id);
    },

    claim: (id, teamId, claimer) =>
      Number(
        db
          .prepare(
            `UPDATE parking_requests SET applying_since = ?, applying_by_user_id = ?
             WHERE id = ? AND team_id = ? AND state = 'pending' AND applying_since IS NULL`,
          )
          .run(claimer.at, claimer.userId, id, teamId).changes,
      ) > 0,

    release: (id) => {
      db.prepare('UPDATE parking_requests SET applying_since = NULL, applying_by_user_id = NULL WHERE id = ?').run(id);
    },

    claimRevoke: (id, teamId, claimer) =>
      Number(
        db
          .prepare(
            `UPDATE parking_requests SET revoking_since = ?, revoking_by_user_id = ?
             WHERE id = ? AND team_id = ? AND state = 'approved' AND revoking_since IS NULL`,
          )
          .run(claimer.at, claimer.userId, id, teamId).changes,
      ) > 0,

    releaseRevoke: (id) => {
      db.prepare('UPDATE parking_requests SET revoking_since = NULL, revoking_by_user_id = NULL WHERE id = ?').run(id);
    },

    revoke: (id, revoker) => {
      db.prepare(
        `UPDATE parking_requests
         SET state = 'revoked', revoked_at = ?, revoked_by_user_id = ?, seen = 0,
             revoking_since = NULL, revoking_by_user_id = NULL
         WHERE id = ? AND state = 'approved'`,
      ).run(revoker.at, revoker.userId, id);
    },

    decide: (id, decision, decider) => {
      db.prepare(
        `UPDATE parking_requests
         SET state = ?, applied_car_number = ?, reject_reason = ?, decided_at = ?, decided_by_user_id = ?, seen = 0,
             applying_since = NULL, applying_by_user_id = NULL
         WHERE id = ? AND state = 'pending'`,
      ).run(
        decision.state,
        decision.state === 'approved' ? decision.appliedCarNumber : null,
        decision.state === 'rejected' ? decision.rejectReason : null,
        decider.at,
        decider.userId,
        id,
      );
    },

    countByRequester: (userId) => countWhere('p.requester_user_id = ?', userId),

    listByRequester: (userId, { limit, offset }) =>
      db
        .prepare(
          `${SELECT_REQUEST} WHERE p.requester_user_id = ?
           ORDER BY p.created_at DESC, p.rowid DESC LIMIT ? OFFSET ?`,
        )
        .all(userId, limit, offset)
        .map(toRecord),

    countPendingByRequester: (userId) => countWhere(`p.requester_user_id = ? AND p.state = 'pending'`, userId),

    countUnseen: (userId) => countWhere(`p.requester_user_id = ? AND p.state <> 'pending' AND p.seen = 0`, userId),

    markSeen: (ids) => {
      const mark = db.prepare('UPDATE parking_requests SET seen = 1 WHERE id = ? AND seen = 0');
      ids.forEach((id) => mark.run(id));
    },

    countByTeam: (teamId, state) => countWhere(`p.team_id = ? AND ${TEAM_LISTS[state].where}`, teamId),

    listByTeam: (teamId, state, { limit, offset }) =>
      db
        .prepare(
          `${SELECT_REQUEST} WHERE p.team_id = ? AND ${TEAM_LISTS[state].where}
           ORDER BY ${TEAM_LISTS[state].order} LIMIT ? OFFSET ?`,
        )
        .all(teamId, limit, offset)
        .map(toRecord),

    removeUser: (userId, teamId) => {
      db.prepare('DELETE FROM parking_requests WHERE team_id = ? AND requester_user_id = ?').run(teamId, userId);
      for (const column of PERSON_COLUMNS) {
        db.prepare(`UPDATE parking_requests SET ${column} = NULL WHERE team_id = ? AND ${column} = ?`).run(teamId, userId);
      }
    },

    removeTeam: (teamId) => {
      db.prepare('DELETE FROM parking_requests WHERE team_id = ?').run(teamId);
    },
  };
}
