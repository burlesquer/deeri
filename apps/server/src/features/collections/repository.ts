import type { AssetSignaturePoint, CollectionLedgerKind } from '@deeri/shared';
import type { Db } from '../../db/connection.js';
import { integer, nullableInteger, nullableText, text, type Row } from '../../db/row.js';

export type CollectionFeature = 'weekly-report' | 'asset' | 'welfare';
export type SignatureStrokes = AssetSignaturePoint[][];

/** 취합을 가리키는 값. 팀이 다르면 읽히지도 고쳐지지도 않는다. */
export interface CollectionRef {
  id: string;
  teamId: string;
}

export interface CollectionRecord extends CollectionRef {
  /** 주간보고서는 주(월요일), 복후비는 달, 자산은 빈 문자열 */
  scope: string;
  requestedAt: number;
  deadline: number;
  recalledAt: number | null;
}

export interface MemberRecord {
  userId: string;
  signedAt: number | null;
  /** 다시 서명해 달라고 요청한 때. 서명하면 비워진다. */
  askedAgainAt: number | null;
}

/** content: 서명할 때의 내용(JSON). 모양은 기능마다 다르다. strokes가 null이면 획이 남아 있지 않은 예전 서명이다. */
export interface SignedContent {
  strokes: SignatureStrokes | null;
  content: string | null;
}

/** 예전에 옮겨 온 서명에는 획이 없을 수 있다. */
export interface SignatureRecord {
  signedAt: number;
  strokes: SignatureStrokes | null;
  content: string | null;
}

/** 한 기능의 취합. 모든 조회와 쓰기는 그 기능과 그 팀의 것에만 닿는다. */
export interface CollectionRepository {
  find(teamId: string, id: string): CollectionRecord | null;
  /** 그 범위에서 회수되지 않은 가장 최근 취합 */
  latest(teamId: string, scope: string): CollectionRecord | null;
  /** 최근 것부터. 회수된 것도 있다. scope를 생략하면 모든 범위 */
  list(teamId: string, scope?: string): CollectionRecord[];
  /** 지금 서명을 받는 것만(회수되지 않았고 기한 전), 최근 것부터. 지난 취합이 쌓여도 읽는 양이 늘지 않는다. */
  listOpen(teamId: string, now: number): CollectionRecord[];
  insert(collection: CollectionRecord, userIds: readonly string[]): void;
  setDeadline(ref: CollectionRef, deadline: number): void;
  /** 회수된 것으로 적고 받은 서명을 지운다. */
  recall(ref: CollectionRef, at: number): void;
  members(ref: CollectionRef): MemberRecord[];
  addMember(ref: CollectionRef, userId: string): void;
  removeMember(ref: CollectionRef, userId: string): void;
  sign(ref: CollectionRef, userId: string, signed: SignedContent, at: number): void;
  unsign(ref: CollectionRef, userId: string): void;
  /** 받은 서명을 지우고, 다시 요청한 때를 적는다. */
  askAgain(ref: CollectionRef, userId: string, at: number): void;
  signature(ref: CollectionRef, userId: string): SignatureRecord | null;
  /** 모든 팀에서, 끝났는데 그때의 엑셀 내용을 아직 남기지 않은 취합. 오래된 것부터 */
  unsettled(now: number): CollectionRecord[];
  /** 끝났을 때의 내용을 남기는 일을 마쳤다. 서명이 풀리거나 대상이 늘면 남긴 것을 버리고 처음으로 돌아간다. */
  settle(ref: CollectionRef, at: number): void;
  /** 이미 있으면 바꿔 쓴다. */
  saveLedger(ref: CollectionRef, kind: CollectionLedgerKind, content: string, at: number): void;
  ledger(ref: CollectionRef, kind: CollectionLedgerKind): string | null;
  /** 그 팀에서 한 서명의 획과 내용만 지운다. 서명했다는 것은 남는다. */
  eraseContent(teamId: string, userId: string): void;
  /** 팀이 없어질 때: 그 팀의 이 기능 취합을 모두 지운다. */
  deleteTeam(teamId: string): void;
  /** 모든 팀에서, 범위가 scope보다 앞선 취합을 지운다(달처럼 글자 순서가 곧 시간 순서인 범위에만 쓴다). */
  deleteScopesBefore(scope: string): void;
}

function toCollection(row: Row): CollectionRecord {
  return {
    id: text(row, 'id'),
    teamId: text(row, 'team_id'),
    scope: text(row, 'scope'),
    requestedAt: integer(row, 'requested_at'),
    deadline: integer(row, 'deadline'),
    recalledAt: nullableInteger(row, 'recalled_at'),
  };
}

const OWN = 'id = ? AND team_id = ? AND feature = ?';
const OF_OWN = `collection_id = (SELECT id FROM collections WHERE ${OWN})`;
const RECENT_FIRST = 'ORDER BY requested_at DESC, rowid DESC';
const CLEAR_SIGNATURE = 'SET signed_at = NULL, strokes = NULL, content = NULL';

export function createCollectionRepository(db: Db, feature: CollectionFeature): CollectionRepository {
  const own = ({ id, teamId }: CollectionRef): [string, string, string] => [id, teamId, feature];

  const find = (teamId: string, id: string): CollectionRecord | null => {
    const row = db.prepare(`SELECT * FROM collections WHERE ${OWN}`).get(...own({ id, teamId }));
    return row ? toCollection(row) : null;
  };

  /** 끝났던 취합에서 다시 서명을 받는다: 그때 남긴 내용은 더는 맞지 않는다. */
  const unsettle = (ref: CollectionRef): void => {
    db.prepare(`DELETE FROM collection_ledgers WHERE ${OF_OWN}`).run(...own(ref));
    db.prepare(`UPDATE collections SET closed_at = NULL WHERE ${OWN}`).run(...own(ref));
  };

  return {
    find,

    latest(teamId, scope) {
      const row = db
        .prepare(
          `SELECT * FROM collections WHERE team_id = ? AND feature = ? AND scope = ? AND recalled_at IS NULL
           ${RECENT_FIRST} LIMIT 1`,
        )
        .get(teamId, feature, scope);
      return row ? toCollection(row) : null;
    },

    list(teamId, scope) {
      const rows =
        scope === undefined
          ? db.prepare(`SELECT * FROM collections WHERE team_id = ? AND feature = ? ${RECENT_FIRST}`).all(teamId, feature)
          : db
              .prepare(`SELECT * FROM collections WHERE team_id = ? AND feature = ? AND scope = ? ${RECENT_FIRST}`)
              .all(teamId, feature, scope);
      return rows.map(toCollection);
    },

    listOpen(teamId, now) {
      return db
        .prepare(`SELECT * FROM collections WHERE team_id = ? AND feature = ? AND recalled_at IS NULL AND deadline > ? ${RECENT_FIRST}`)
        .all(teamId, feature, now)
        .map(toCollection);
    },

    insert(collection, userIds) {
      db.prepare(
        `INSERT INTO collections (id, team_id, feature, scope, requested_at, deadline, recalled_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        collection.id,
        collection.teamId,
        feature,
        collection.scope,
        collection.requestedAt,
        collection.deadline,
        collection.recalledAt,
      );
      const insertMember = db.prepare('INSERT INTO collection_members (collection_id, user_id) VALUES (?, ?)');
      for (const userId of userIds) insertMember.run(collection.id, userId);
    },

    setDeadline(ref, deadline) {
      db.prepare(`UPDATE collections SET deadline = ? WHERE ${OWN}`).run(deadline, ...own(ref));
    },

    recall(ref, at) {
      db.prepare(`UPDATE collections SET recalled_at = ? WHERE ${OWN}`).run(at, ...own(ref));
      db.prepare(`UPDATE collection_members ${CLEAR_SIGNATURE}, asked_again_at = NULL WHERE ${OF_OWN}`).run(...own(ref));
    },

    members: (ref) =>
      db
        .prepare(`SELECT user_id, signed_at, asked_again_at FROM collection_members WHERE ${OF_OWN} ORDER BY rowid`)
        .all(...own(ref))
        .map((row) => ({
          userId: text(row, 'user_id'),
          signedAt: nullableInteger(row, 'signed_at'),
          askedAgainAt: nullableInteger(row, 'asked_again_at'),
        })),

    deleteTeam(teamId) {
      db.prepare('DELETE FROM collections WHERE team_id = ? AND feature = ?').run(teamId, feature);
    },

    deleteScopesBefore(scope) {
      db.prepare('DELETE FROM collections WHERE feature = ? AND scope < ?').run(feature, scope);
    },

    eraseContent(teamId, userId) {
      db.prepare(
        `UPDATE collection_members SET strokes = NULL, content = NULL
         WHERE user_id = ? AND collection_id IN (SELECT id FROM collections WHERE team_id = ? AND feature = ?)`,
      ).run(userId, teamId, feature);
    },

    addMember(ref, userId) {
      db.prepare(`INSERT INTO collection_members (collection_id, user_id) SELECT id, ? FROM collections WHERE ${OWN}`).run(
        userId,
        ...own(ref),
      );
      unsettle(ref);
    },

    removeMember(ref, userId) {
      db.prepare(`DELETE FROM collection_members WHERE ${OF_OWN} AND user_id = ?`).run(...own(ref), userId);
    },

    sign(ref, userId, signed, at) {
      db.prepare(
        `UPDATE collection_members SET signed_at = ?, strokes = ?, content = ?, asked_again_at = NULL WHERE ${OF_OWN} AND user_id = ?`,
      ).run(at, signed.strokes && JSON.stringify(signed.strokes), signed.content, ...own(ref), userId);
    },

    unsign(ref, userId) {
      const { changes } = db
        .prepare(`UPDATE collection_members ${CLEAR_SIGNATURE} WHERE ${OF_OWN} AND user_id = ?`)
        .run(...own(ref), userId);
      // 대상이 아닌 사람이 자기 것을 고쳐도 끝난 취합은 그대로다.
      if (changes > 0) unsettle(ref);
    },

    askAgain(ref, userId, at) {
      db.prepare(`UPDATE collection_members ${CLEAR_SIGNATURE}, asked_again_at = ? WHERE ${OF_OWN} AND user_id = ?`).run(
        at,
        ...own(ref),
        userId,
      );
      unsettle(ref);
    },

    unsettled: (now) =>
      db
        .prepare(
          `SELECT * FROM collections WHERE feature = ? AND closed_at IS NULL AND recalled_at IS NULL
             AND (deadline <= ? OR NOT EXISTS (
               SELECT 1 FROM collection_members WHERE collection_id = collections.id AND signed_at IS NULL))
           ORDER BY requested_at, rowid`,
        )
        .all(feature, now)
        .map(toCollection),

    settle(ref, at) {
      db.prepare(`UPDATE collections SET closed_at = ? WHERE ${OWN}`).run(at, ...own(ref));
    },

    saveLedger(ref, kind, content, at) {
      db.prepare(
        `INSERT INTO collection_ledgers (collection_id, kind, content, created_at)
           SELECT id, ?, ?, ? FROM collections WHERE ${OWN}
         ON CONFLICT (collection_id, kind) DO UPDATE SET content = excluded.content, created_at = excluded.created_at`,
      ).run(kind, content, at, ...own(ref));
    },

    ledger(ref, kind) {
      const row = db.prepare(`SELECT content FROM collection_ledgers WHERE ${OF_OWN} AND kind = ?`).get(...own(ref), kind);
      return row ? text(row, 'content') : null;
    },

    signature(ref, userId) {
      const row = db
        .prepare(`SELECT signed_at, strokes, content FROM collection_members WHERE ${OF_OWN} AND user_id = ?`)
        .get(...own(ref), userId);
      const signedAt = row ? nullableInteger(row, 'signed_at') : null;
      if (!row || signedAt === null) return null;
      const strokes = nullableText(row, 'strokes');
      // 획은 받을 때 스키마로 검증한 값을 그대로 저장한 것이다.
      return {
        signedAt,
        strokes: strokes === null ? null : (JSON.parse(strokes) as SignatureStrokes),
        content: nullableText(row, 'content'),
      };
    },
  };
}
