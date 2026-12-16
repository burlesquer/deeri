import { describe, expect, it } from 'vitest';
import { createPetZoomStore, type PetZoomFileSystem } from './pet-zoom-store';

function memoryFs(initial?: string): PetZoomFileSystem & { content(): string | undefined } {
  let content = initial;
  return {
    existsSync: () => content !== undefined,
    readFileSync: () => content ?? '',
    writeFileSync: (_path, data) => {
      content = data;
    },
    content: () => content,
  };
}

describe('pet zoom store', () => {
  it('has nothing until a size is chosen', () => {
    expect(createPetZoomStore(memoryFs(), 'zoom.json').load()).toBeNull();
  });

  it('remembers the chosen sizes of the character and the menu', () => {
    const fs = memoryFs();
    createPetZoomStore(fs, 'zoom.json').save({ character: 3, menu: 5 });

    expect(createPetZoomStore(fs, 'zoom.json').load()).toEqual({ character: 3, menu: 5 });
  });

  it('reads the single size an older version saved as the size of both', () => {
    expect(createPetZoomStore(memoryFs('{"zoom":4}'), 'zoom.json').load()).toEqual({ character: 4, menu: 4 });
  });

  it('treats a broken or out-of-range file as nothing chosen', () => {
    expect(createPetZoomStore(memoryFs('not json'), 'zoom.json').load()).toBeNull();
    expect(createPetZoomStore(memoryFs('{"zoom":9}'), 'zoom.json').load()).toBeNull();
    expect(createPetZoomStore(memoryFs('{"zoom":"4"}'), 'zoom.json').load()).toBeNull();
    expect(createPetZoomStore(memoryFs('{"character":4}'), 'zoom.json').load()).toBeNull();
    expect(createPetZoomStore(memoryFs('{"character":4,"menu":2}'), 'zoom.json').load()).toBeNull();
  });

  it('does not write sizes that are not steps', () => {
    const fs = memoryFs();
    createPetZoomStore(fs, 'zoom.json').save({ character: 4, menu: 9 });

    expect(fs.content()).toBeUndefined();
  });
});
