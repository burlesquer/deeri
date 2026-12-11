import { CHARACTER_PARTS, type Character, type CharacterPart } from '@deeri/shared';
import { BODIES } from './bodies';
import { BODY_OFFSET_Y, CANVAS_ROWS, gridToPaths, SPRITE_COLUMNS, type PathLayer } from './grid';
import { armbandColours, layoutArmbands, NO_ARMBANDS, type ArmbandFlags } from './armbands';
import { FACES, HATS, NECKS } from './parts';

export { armbandsFor, NO_ARMBANDS, type ArmbandFlags } from './armbands';

/** 완장은 역할이 아니라 자리(왼팔/오른팔)별 레이어다. 한쪽에 둘을 차면 한 레이어에 함께 그린다. */
export type SpriteLayerId = 'body' | 'armband-left' | 'armband-right' | 'neck' | 'face' | 'hat';

export interface SpriteLayer {
  id: SpriteLayerId;
  /** 캔버스(16×22) 안에서의 위치 */
  x: number;
  y: number;
  paths: readonly PathLayer[];
  /** 몸통에만 있는, 눈을 감은 프레임 */
  blinkPaths?: readonly PathLayer[];
}

export interface ComposedCharacter {
  width: number;
  height: number;
  /** 아래에서 위로 그리는 순서 */
  layers: readonly SpriteLayer[];
}

export interface ComposeOptions {
  armbands?: ArmbandFlags;
}

// 경로는 부품마다 한 번만 계산해 둔다.
const BODY_PATHS = BODIES.map((body) => ({
  paths: gridToPaths(body.rows),
  blinkPaths: gridToPaths(body.blinkRows),
}));
const toPaths = (list: readonly (readonly string[] | null)[]) =>
  list.map((rows) => (rows ? gridToPaths(rows) : null));
const HAT_PATHS = toPaths(HATS);
const FACE_PATHS = toPaths(FACES);
const NECK_PATHS = toPaths(NECKS);

function assertPart(part: CharacterPart, index: number): void {
  if (!Number.isInteger(index) || index < 0 || index >= CHARACTER_PARTS[part].length) {
    throw new RangeError(`캐릭터 부품 "${part}"의 값 ${index}이(가) 범위를 벗어났습니다.`);
  }
}

/**
 * 캐릭터 조합을 레이어별 path 데이터로 만든다. (순수 함수)
 * 그리는 순서: 몸통 → 왼쪽 완장 → 오른쪽 완장 → 목 → 얼굴 → 모자
 */
export function composeCharacter(character: Character, options: ComposeOptions = {}): ComposedCharacter {
  (Object.keys(CHARACTER_PARTS) as CharacterPart[]).forEach((part) => assertPart(part, character[part]));

  const armbands = options.armbands ?? NO_ARMBANDS;
  const body = BODIES[character.body];
  const bodyPaths = BODY_PATHS[character.body];
  if (!body || !bodyPaths) throw new RangeError('몸통 데이터가 없습니다.');

  const optional = (
    id: SpriteLayerId,
    paths: readonly PathLayer[] | null | undefined,
    x: number,
    y: number,
  ): SpriteLayer[] => (paths ? [{ id, x, y, paths }] : []);

  const layers: SpriteLayer[] = [
    { id: 'body', x: 0, y: BODY_OFFSET_Y, ...bodyPaths },
    ...layoutArmbands(armbandColours(armbands), body).map(
      (band): SpriteLayer => ({
        id: `armband-${band.side}`,
        x: band.x,
        y: BODY_OFFSET_Y + band.y,
        paths: gridToPaths(band.rows),
      }),
    ),
    ...optional('neck', NECK_PATHS[character.neck], 0, BODY_OFFSET_Y + body.ny),
    ...optional('face', FACE_PATHS[character.face], 0, BODY_OFFSET_Y + body.ey - 1),
    ...optional('hat', HAT_PATHS[character.hat], 0, body.ty + 1),
  ];

  return { width: SPRITE_COLUMNS, height: CANVAS_ROWS, layers };
}
