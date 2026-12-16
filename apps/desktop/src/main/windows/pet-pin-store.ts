import { z } from 'zod';
import { DEFAULT_PET_PINS, PET_MENU_LEVEL_MAX_LENGTH, normalizePetPins, type PetPins } from '../../common/pet-pin';
import { logError } from '../log';

const pinsSchema = z.object({
  character: z.boolean(),
  menu: z.boolean(),
  menuLevel: z.string().min(1).max(PET_MENU_LEVEL_MAX_LENGTH).nullable(),
});

export interface PetPinFileSystem {
  existsSync(path: string): boolean;
  readFileSync(path: string, encoding: 'utf8'): string;
  writeFileSync(path: string, data: string, encoding: 'utf8'): void;
}

export interface PetPinStore {
  /** 고정한 적이 없으면(또는 파일을 읽을 수 없으면) 아무것도 고정하지 않은 값 */
  load(): PetPins;
  save(pins: PetPins): void;
}

/** 펫의 무엇을 고정했는지(common/pet-pin.ts)를 userData 아래 JSON 파일로 기억한다. 이 PC에만 남는다. */
export function createPetPinStore(fs: PetPinFileSystem, filePath: string): PetPinStore {
  return {
    load() {
      if (!fs.existsSync(filePath)) return DEFAULT_PET_PINS;
      try {
        const parsed = pinsSchema.safeParse(JSON.parse(fs.readFileSync(filePath, 'utf8')));
        return parsed.success ? normalizePetPins(parsed.data) : DEFAULT_PET_PINS;
      } catch (error) {
        logError('pet-pin-store', error);
        return DEFAULT_PET_PINS;
      }
    },
    save(pins) {
      try {
        fs.writeFileSync(filePath, JSON.stringify(pinsSchema.parse(pins)), 'utf8');
      } catch (error) {
        logError('pet-pin-store', error);
      }
    },
  };
}
