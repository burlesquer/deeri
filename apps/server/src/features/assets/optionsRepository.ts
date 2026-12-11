import { ASSET_DEFAULT_CATEGORIES, ASSET_DEFAULT_PURPOSES, type AssetOptionsDto } from '@deeri/shared';
import { z } from 'zod';
import type { Db } from '../../db/connection.js';
import { text } from '../../db/row.js';

const storedListSchema = z.array(z.string());

export interface AssetOptionsRepository {
  /** 저장한 목록이 없으면 기본 목록 */
  find(teamId: string): AssetOptionsDto;
  save(teamId: string, options: AssetOptionsDto): void;
}

export function createAssetOptionsRepository(db: Db): AssetOptionsRepository {
  return {
    find: (teamId) => {
      const row = db.prepare('SELECT categories, purposes FROM asset_options WHERE team_id = ?').get(teamId);
      if (!row) return { categories: [...ASSET_DEFAULT_CATEGORIES], purposes: [...ASSET_DEFAULT_PURPOSES] };
      return {
        categories: storedListSchema.parse(JSON.parse(text(row, 'categories'))),
        purposes: storedListSchema.parse(JSON.parse(text(row, 'purposes'))),
      };
    },

    save: (teamId, options) => {
      db.prepare(
        `INSERT INTO asset_options (team_id, categories, purposes) VALUES (?, ?, ?)
         ON CONFLICT (team_id) DO UPDATE SET categories = excluded.categories, purposes = excluded.purposes`,
      ).run(teamId, JSON.stringify(options.categories), JSON.stringify(options.purposes));
    },
  };
}
