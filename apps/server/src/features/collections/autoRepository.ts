import type { AutoCollectionCycle, AutoCollectionSettings } from '@deeri/shared';
import type { Db } from '../../db/connection.js';
import { integer, nullableInteger, nullableText, text, type Row } from '../../db/row.js';
import type { CollectionFeature } from './repository.js';

export interface AutoRecord extends AutoCollectionSettings {
  teamId: string;
  /** 다음에 보낼 때. 꺼져 있으면 null */
  nextAt: number | null;
}

/** 자동 취합 요청의 설정. 팀과 기능마다 하나다. */
export interface AutoRepository {
  find(teamId: string): AutoRecord | null;
  save(record: AutoRecord): void;
  /** 보낼 때가 된 팀들 */
  due(now: number): AutoRecord[];
  /** 보낸 뒤: 다음 때를 적는다. 더 보낼 것이 없으면(null) 끈다. */
  advance(teamId: string, nextAt: number | null): void;
}

const COLUMNS = `team_id, enabled, cycle, weekday, month_day, send_date, send_time, deadline_days, deadline_time, user_ids, next_at`;

function toRecord(row: Row): AutoRecord {
  const userIds = nullableText(row, 'user_ids');
  return {
    teamId: text(row, 'team_id'),
    enabled: integer(row, 'enabled') === 1,
    // CHECK 제약으로 세 값만 들어간다.
    cycle: text(row, 'cycle') as AutoCollectionCycle,
    weekday: integer(row, 'weekday'),
    monthDay: integer(row, 'month_day'),
    date: nullableText(row, 'send_date'),
    time: text(row, 'send_time'),
    deadlineDays: integer(row, 'deadline_days'),
    deadlineTime: text(row, 'deadline_time'),
    // 저장할 때 스키마로 검증한 문자열 배열이다.
    userIds: userIds === null ? null : (JSON.parse(userIds) as string[]),
    nextAt: nullableInteger(row, 'next_at'),
  };
}

export function createAutoRepository(db: Db, feature: CollectionFeature): AutoRepository {
  return {
    find(teamId) {
      const row = db.prepare(`SELECT ${COLUMNS} FROM collection_autos WHERE team_id = ? AND feature = ?`).get(teamId, feature);
      return row ? toRecord(row) : null;
    },

    save(record) {
      db.prepare(
        `INSERT INTO collection_autos (feature, ${COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (team_id, feature) DO UPDATE SET
           enabled = excluded.enabled, cycle = excluded.cycle, weekday = excluded.weekday, month_day = excluded.month_day,
           send_date = excluded.send_date, send_time = excluded.send_time, deadline_days = excluded.deadline_days,
           deadline_time = excluded.deadline_time, user_ids = excluded.user_ids, next_at = excluded.next_at`,
      ).run(
        feature,
        record.teamId,
        record.enabled ? 1 : 0,
        record.cycle,
        record.weekday,
        record.monthDay,
        record.date,
        record.time,
        record.deadlineDays,
        record.deadlineTime,
        record.userIds === null ? null : JSON.stringify(record.userIds),
        record.nextAt,
      );
    },

    due: (now) =>
      db
        .prepare(`SELECT ${COLUMNS} FROM collection_autos WHERE feature = ? AND enabled = 1 AND next_at <= ? ORDER BY next_at`)
        .all(feature, now)
        .map(toRecord),

    advance(teamId, nextAt) {
      db.prepare('UPDATE collection_autos SET next_at = ?, enabled = ? WHERE team_id = ? AND feature = ?').run(
        nextAt,
        nextAt === null ? 0 : 1,
        teamId,
        feature,
      );
    },
  };
}
