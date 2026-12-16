import { z } from 'zod';
import { PET_ZOOM_MAX, PET_ZOOM_MIN, type PetZooms } from '../../common/pet-zoom';
import { logError } from '../log';

const stepSchema = z.number().int().min(PET_ZOOM_MIN).max(PET_ZOOM_MAX);
const zoomsSchema = z.object({ character: stepSchema, menu: stepSchema });
/** 캐릭터와 메뉴를 한 크기로 줄이던 버전이 남긴 파일 */
const singleZoomSchema = z.object({ zoom: stepSchema });

export interface PetZoomFileSystem {
  existsSync(path: string): boolean;
  readFileSync(path: string, encoding: 'utf8'): string;
  writeFileSync(path: string, data: string, encoding: 'utf8'): void;
}

export interface PetZoomStore {
  /** 고른 적이 없으면(또는 파일을 읽을 수 없으면) null */
  load(): PetZooms | null;
  save(zooms: PetZooms): void;
}

function readZooms(content: unknown): PetZooms | null {
  const zooms = zoomsSchema.safeParse(content);
  if (zooms.success) return zooms.data;
  // 예전 버전의 크기 하나는 캐릭터와 메뉴 모두의 크기였다: 업데이트한 뒤에도 보이는 크기가 그대로다.
  const single = singleZoomSchema.safeParse(content);
  return single.success ? { character: single.data.zoom, menu: single.data.zoom } : null;
}

/** 고른 펫 크기 단계(캐릭터, 메뉴)를 userData 아래 JSON 파일로 기억한다. 이 PC에만 남는다. */
export function createPetZoomStore(fs: PetZoomFileSystem, filePath: string): PetZoomStore {
  return {
    load() {
      if (!fs.existsSync(filePath)) return null;
      try {
        return readZooms(JSON.parse(fs.readFileSync(filePath, 'utf8')));
      } catch (error) {
        logError('pet-zoom-store', error);
        return null;
      }
    },
    save(zooms) {
      try {
        fs.writeFileSync(filePath, JSON.stringify(zoomsSchema.parse(zooms)), 'utf8');
      } catch (error) {
        logError('pet-zoom-store', error);
      }
    },
  };
}
