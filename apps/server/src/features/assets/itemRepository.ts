import type { Db } from '../../db/connection.js';
import { integer, nullableText, text, type Row } from '../../db/row.js';

/** 자산 한 건. ownerId가 null이면 공용 */
export interface AssetRecord {
  id: string;
  teamId: string;
  ownerId: string | null;
  category: string;
  /** reissue이면 빈 문자열일 수 있다 */
  assetCode: string;
  /** 재발급 표가 따로 있던 때의 줄은 용도가 비어 있다. */
  purpose: string;
  note: string;
  /** 자산코드 재발급이 필요한지. 아니면 serial과 request는 빈 문자열이다. */
  reissue: boolean;
  serial: string;
  request: string;
  createdAt: number;
}

export type AssetFields = Pick<
  AssetRecord,
  'category' | 'assetCode' | 'purpose' | 'note' | 'reissue' | 'serial' | 'request'
>;

/** 자산 저장소. 목록은 적은 순서(오래된 것 먼저)다. */
export interface AssetItemRepository {
  findById(id: string): AssetRecord | null;
  /** ownerId가 null이면 공용 */
  listByOwner(teamId: string, ownerId: string | null): AssetRecord[];
  countByOwner(teamId: string, ownerId: string | null): number;
  insert(record: AssetRecord): void;
  update(id: string, fields: AssetFields): void;
  delete(id: string): void;
}

function toRecord(row: Row): AssetRecord {
  return {
    id: text(row, 'id'),
    teamId: text(row, 'team_id'),
    ownerId: nullableText(row, 'owner_user_id'),
    category: text(row, 'category'),
    assetCode: text(row, 'asset_code'),
    purpose: text(row, 'purpose'),
    note: text(row, 'note'),
    reissue: integer(row, 'reissue') === 1,
    serial: text(row, 'serial'),
    request: text(row, 'request'),
    createdAt: integer(row, 'created_at'),
  };
}

const fieldValues = (fields: AssetFields): (string | number)[] => [
  fields.category,
  fields.assetCode,
  fields.purpose,
  fields.note,
  fields.reissue ? 1 : 0,
  fields.serial,
  fields.request,
];

// owner_user_id IS ? 는 NULL(공용)도 같은 식으로 비교한다.
const OF_OWNER = 'team_id = ? AND owner_user_id IS ?';

export function createAssetItemRepository(db: Db): AssetItemRepository {
  return {
    findById: (id) => {
      const row = db.prepare('SELECT * FROM asset_items WHERE id = ?').get(id);
      return row ? toRecord(row) : null;
    },

    listByOwner: (teamId, ownerId) =>
      db
        .prepare(`SELECT * FROM asset_items WHERE ${OF_OWNER} ORDER BY created_at ASC, rowid ASC`)
        .all(teamId, ownerId)
        .map(toRecord),

    countByOwner: (teamId, ownerId) => {
      const row = db.prepare(`SELECT COUNT(*) AS n FROM asset_items WHERE ${OF_OWNER}`).get(teamId, ownerId);
      return row ? integer(row, 'n') : 0;
    },

    insert: (record) => {
      db.prepare(
        `INSERT INTO asset_items (id, team_id, owner_user_id, category, asset_code, purpose, note,
                                  reissue, serial, request, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(record.id, record.teamId, record.ownerId, ...fieldValues(record), record.createdAt);
    },

    update: (id, fields) => {
      db.prepare(
        `UPDATE asset_items
         SET category = ?, asset_code = ?, purpose = ?, note = ?, reissue = ?, serial = ?, request = ?
         WHERE id = ?`,
      ).run(...fieldValues(fields), id);
    },

    delete: (id) => {
      db.prepare('DELETE FROM asset_items WHERE id = ?').run(id);
    },
  };
}
