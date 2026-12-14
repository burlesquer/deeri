import { z } from 'zod';
import { PET_ZOOM_MAX, PET_ZOOM_MIN } from '../../common/pet-zoom';
import { logError } from '../log';

const zoomSchema = z.object({ zoom: z.number().int().min(PET_ZOOM_MIN).max(PET_ZOOM_MAX) });

export interface PetZoomFileSystem {
  existsSync(path: string): boolean;
  readFileSync(path: string, encoding: 'utf8'): string;
  writeFileSync(path: string, data: string, encoding: 'utf8'): void;
}

export interface PetZoomStore {
  /** 고른 적이 없으면(또는 파일을 읽을 수 없으면) null */
  load(): number | null;
  save(zoom: number): void;
}

/** 고른 펫 크기 단계를 userData 아래 JSON 파일로 기억한다. 이 PC에만 남는다. */
export function createPetZoomStore(fs: PetZoomFileSystem, filePath: string): PetZoomStore {
  return {
    load() {
      if (!fs.existsSync(filePath)) return null;
      try {
        const parsed = zoomSchema.safeParse(JSON.parse(fs.readFileSync(filePath, 'utf8')));
        return parsed.success ? parsed.data.zoom : null;
      } catch (error) {
        logError('pet-zoom-store', error);
        return null;
      }
    },
    save(zoom) {
      try {
        fs.writeFileSync(filePath, JSON.stringify(zoomSchema.parse({ zoom })), 'utf8');
      } catch (error) {
        logError('pet-zoom-store', error);
      }
    },
  };
}
