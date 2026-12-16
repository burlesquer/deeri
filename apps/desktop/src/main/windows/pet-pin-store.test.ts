import { describe, expect, it } from 'vitest';
import { DEFAULT_PET_PINS } from '../../common/pet-pin';
import { createPetPinStore, type PetPinFileSystem } from './pet-pin-store';

function memoryFs(initial?: string): PetPinFileSystem {
  let content = initial;
  return {
    existsSync: () => content !== undefined,
    readFileSync: () => content ?? '',
    writeFileSync: (_path, data) => {
      content = data;
    },
  };
}

describe('pet pin store', () => {
  it('has nothing pinned until something is pinned', () => {
    expect(createPetPinStore(memoryFs(), 'pin.json').load()).toEqual(DEFAULT_PET_PINS);
  });

  it('remembers what was pinned, and that it was let go again', () => {
    const fs = memoryFs();
    const pinned = { character: true, menu: true, menuLevel: 'team' };
    createPetPinStore(fs, 'pin.json').save(pinned);
    expect(createPetPinStore(fs, 'pin.json').load()).toEqual(pinned);

    createPetPinStore(fs, 'pin.json').save(DEFAULT_PET_PINS);
    expect(createPetPinStore(fs, 'pin.json').load()).toEqual(DEFAULT_PET_PINS);
  });

  it('remembers the character and the menu apart', () => {
    const fs = memoryFs();
    createPetPinStore(fs, 'pin.json').save({ character: false, menu: true, menuLevel: null });
    expect(createPetPinStore(fs, 'pin.json').load()).toEqual({ character: false, menu: true, menuLevel: null });
  });

  it('treats a broken file as nothing pinned: a pet that cannot be moved by mistake is worse than one that can', () => {
    for (const content of ['not json', '{"character":"yes","menu":false,"menuLevel":null}', '{}', '{"pinned":true}', '[]']) {
      expect(createPetPinStore(memoryFs(content), 'pin.json').load()).toEqual(DEFAULT_PET_PINS);
    }
  });

  it('drops a level kept for a menu that is not pinned', () => {
    const store = createPetPinStore(memoryFs('{"character":true,"menu":false,"menuLevel":"team"}'), 'pin.json');
    expect(store.load()).toEqual({ character: true, menu: false, menuLevel: null });
  });
});
