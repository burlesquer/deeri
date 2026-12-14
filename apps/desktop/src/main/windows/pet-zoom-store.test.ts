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

  it('remembers the chosen size', () => {
    const fs = memoryFs();
    createPetZoomStore(fs, 'zoom.json').save(4);

    expect(createPetZoomStore(fs, 'zoom.json').load()).toBe(4);
  });

  it('treats a broken or out-of-range file as nothing chosen', () => {
    expect(createPetZoomStore(memoryFs('not json'), 'zoom.json').load()).toBeNull();
    expect(createPetZoomStore(memoryFs('{"zoom":9}'), 'zoom.json').load()).toBeNull();
    expect(createPetZoomStore(memoryFs('{"zoom":"4"}'), 'zoom.json').load()).toBeNull();
  });
});
