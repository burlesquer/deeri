import { z } from 'zod';
import { logError } from '../log';
import type { Point } from './geometry';

const COORDINATE_LIMIT = 100_000;
const coordinate = z.number().int().min(-COORDINATE_LIMIT).max(COORDINATE_LIMIT);
const pointSchema = z.object({ x: coordinate, y: coordinate });

export interface PositionFileSystem {
  existsSync(path: string): boolean;
  readFileSync(path: string, encoding: 'utf8'): string;
  writeFileSync(path: string, data: string, encoding: 'utf8'): void;
}

export interface PositionStore {
  load(): Point | null;
  save(position: Point): void;
}

/** 펫 창의 마지막 위치를 userData 아래 JSON 파일로 기억한다. */
export function createPositionStore(fs: PositionFileSystem, filePath: string): PositionStore {
  return {
    load() {
      if (!fs.existsSync(filePath)) return null;
      try {
        const parsed = pointSchema.safeParse(JSON.parse(fs.readFileSync(filePath, 'utf8')));
        return parsed.success ? parsed.data : null;
      } catch (error) {
        logError('position-store', error);
        return null;
      }
    },
    save(position) {
      try {
        fs.writeFileSync(filePath, JSON.stringify(pointSchema.parse(position)), 'utf8');
      } catch (error) {
        logError('position-store', error);
      }
    },
  };
}
