import type { AssetDto, AssetSignaturePoint } from '@deeri/shared';
import type { Db } from '../../db/connection.js';
import { integer, nullableInteger, nullableText, text, type Row } from '../../db/row.js';

export interface CollectionRecord {
  id: string;
  teamId: string;
  /** 취합 알림을 보낸 때 */
  requestedAt: number;
}

/** 취합 대상 한 사람 */
export interface SubmissionRecord {
  collectionId: string;
  userId: string;
  /** 서명해 확인한 때. 확인 전이거나 확인이 풀렸으면 null */
  confirmedAt: number | null;
}

/** 서명 한 번에 남기는 것: 그린 획과, 서명할 때의 목록(자산 확인서에 그려진 그대로) */
export interface SignedSheet {
  strokes: AssetSignaturePoint[][];
  assets: AssetDto[];
}

/** 저장된 서명. 목록을 떠 두기 전에 한 서명은 assets가 null이다. */
export interface SignatureRecord {
  signedAt: number;
  strokes: AssetSignaturePoint[][];
  assets: AssetDto[] | null;
}

export interface AssetCollectionRepository {
  /** 팀의 지금 취합(가장 최근 것). 한 번도 없었으면 null */
  latest(teamId: string): CollectionRecord | null;
  /**
   * 새 취합으로 바꾼다: 대상마다 확인 전(pending) 행을 넣고, 그 팀의 지난 취합과 거기 남은 서명은 지운다
   * (지난 취합은 어디서도 다시 볼 수 없다). 한 트랜잭션 안에서 부른다.
   */
  replace(collection: CollectionRecord, userIds: readonly string[]): void;
  submissions(collectionId: string): SubmissionRecord[];
  /** 서명해 확인한 것으로 적는다. 서명과 그때의 목록을 함께 남긴다. */
  confirm(collectionId: string, userId: string, sheet: SignedSheet, at: number): void;
  /** 확인을 푼다: 확인한 때와 서명, 떠 둔 목록을 지운다. */
  unconfirm(collectionId: string, userId: string): void;
  /** 확인한 사람의 서명. 확인 전이면 null */
  signature(collectionId: string, userId: string): SignatureRecord | null;
}

function toSubmission(row: Row): SubmissionRecord {
  return {
    collectionId: text(row, 'collection_id'),
    userId: text(row, 'user_id'),
    confirmedAt: nullableInteger(row, 'confirmed_at'),
  };
}

// 서명 획(strokes)은 크다. 상태를 볼 때는 읽지 않는다.
const SUBMISSION_COLUMNS = 'collection_id, user_id, confirmed_at';
const OF_MEMBER = 'collection_id = ? AND user_id = ?';

export function createAssetCollectionRepository(db: Db): AssetCollectionRepository {
  return {
    latest: (teamId) => {
      const row = db
        .prepare(
          `SELECT * FROM asset_collections WHERE team_id = ?
           ORDER BY requested_at DESC, rowid DESC LIMIT 1`,
        )
        .get(teamId);
      if (!row) return null;
      return { id: text(row, 'id'), teamId: text(row, 'team_id'), requestedAt: integer(row, 'requested_at') };
    },

    replace: (collection, userIds) => {
      db.prepare('DELETE FROM asset_submissions WHERE team_id = ?').run(collection.teamId);
      db.prepare('DELETE FROM asset_collections WHERE team_id = ?').run(collection.teamId);
      db.prepare('INSERT INTO asset_collections (id, team_id, requested_at) VALUES (?, ?, ?)').run(
        collection.id,
        collection.teamId,
        collection.requestedAt,
      );
      const insert = db.prepare(
        'INSERT INTO asset_submissions (collection_id, user_id, team_id) VALUES (?, ?, ?)',
      );
      for (const userId of userIds) insert.run(collection.id, userId, collection.teamId);
    },

    submissions: (collectionId) =>
      db
        .prepare(`SELECT ${SUBMISSION_COLUMNS} FROM asset_submissions WHERE collection_id = ?`)
        .all(collectionId)
        .map(toSubmission),

    confirm: (collectionId, userId, sheet, at) => {
      db.prepare(`UPDATE asset_submissions SET confirmed_at = ?, strokes = ?, assets = ? WHERE ${OF_MEMBER}`).run(
        at,
        JSON.stringify(sheet.strokes),
        JSON.stringify(sheet.assets),
        collectionId,
        userId,
      );
    },

    unconfirm: (collectionId, userId) => {
      db.prepare(
        `UPDATE asset_submissions SET confirmed_at = NULL, strokes = NULL, assets = NULL WHERE ${OF_MEMBER}`,
      ).run(
        collectionId,
        userId,
      );
    },

    signature: (collectionId, userId) => {
      const row = db
        .prepare(`SELECT confirmed_at, strokes, assets FROM asset_submissions WHERE ${OF_MEMBER}`)
        .get(collectionId, userId);
      const strokes = row ? nullableText(row, 'strokes') : null;
      const signedAt = row ? nullableInteger(row, 'confirmed_at') : null;
      if (strokes === null || signedAt === null) return null;
      const assets = row ? nullableText(row, 'assets') : null;
      // 획은 넣을 때 스키마로 검증한 값을, 목록은 서버가 만든 값을 그대로 저장한 것이다.
      // 목록을 떠 두기 전에 한 서명에는 목록이 없다.
      return {
        signedAt,
        strokes: JSON.parse(strokes) as AssetSignaturePoint[][],
        assets: assets === null ? null : (JSON.parse(assets) as AssetDto[]),
      };
    },
  };
}
