import { parkingAccountPushSchema, type ParkingAccountPush, type ParkingCouponDto } from '@deeri/shared';
import type { Db } from '../../db/connection.js';
import { integer, text, type Row } from '../../db/row.js';

/** 팀의 아이파킹 계정 행. 행이 있다 = 인증한 적이 있고 해제하지 않았다(verified 또는 expired). */
export interface ParkingAccountRecord {
  teamId: string;
  state: 'verified' | 'expired';
  store: string;
  parkingLot: string;
  coupons: ParkingCouponDto[];
  /** 현황을 올린 때의 서버 시각 (epoch ms) */
  fetchedAt: number;
}

export interface ParkingAccountRepository {
  /** 행이 없으면(none) null */
  find(teamId: string): ParkingAccountRecord | null;
  /** 인증됨으로 두고 현황을 통째로 바꾼다. */
  saveVerified(teamId: string, snapshot: ParkingAccountPush, fetchedAt: number): void;
  /** 로그인이 풀렸다. 현황은 그대로 둔다. 행이 없으면 아무것도 하지 않는다. */
  markExpired(teamId: string): void;
  /** 계정 상태와 현황을 지운다(none). */
  remove(teamId: string): void;
}

const couponsSchema = parkingAccountPushSchema.shape.coupons;

function toState(value: string): ParkingAccountRecord['state'] {
  if (value !== 'verified' && value !== 'expired') throw new TypeError(`Unknown parking account state ${value}`);
  return value;
}

function toRecord(row: Row): ParkingAccountRecord {
  return {
    teamId: text(row, 'team_id'),
    state: toState(text(row, 'state')),
    store: text(row, 'store'),
    parkingLot: text(row, 'parking_lot'),
    coupons: couponsSchema.parse(JSON.parse(text(row, 'coupons'))),
    fetchedAt: integer(row, 'fetched_at'),
  };
}

export function createParkingAccountRepository(db: Db): ParkingAccountRepository {
  return {
    find: (teamId) => {
      const row = db.prepare('SELECT * FROM parking_accounts WHERE team_id = ?').get(teamId);
      return row ? toRecord(row) : null;
    },

    saveVerified: (teamId, snapshot, fetchedAt) => {
      db.prepare(
        `INSERT INTO parking_accounts (team_id, state, store, parking_lot, coupons, fetched_at)
         VALUES (?, 'verified', ?, ?, ?, ?)
         ON CONFLICT (team_id) DO UPDATE SET
           state = excluded.state, store = excluded.store, parking_lot = excluded.parking_lot,
           coupons = excluded.coupons, fetched_at = excluded.fetched_at`,
      ).run(teamId, snapshot.store, snapshot.parkingLot, JSON.stringify(snapshot.coupons), fetchedAt);
    },

    markExpired: (teamId) => {
      db.prepare(`UPDATE parking_accounts SET state = 'expired' WHERE team_id = ?`).run(teamId);
    },

    remove: (teamId) => {
      db.prepare('DELETE FROM parking_accounts WHERE team_id = ?').run(teamId);
    },
  };
}
