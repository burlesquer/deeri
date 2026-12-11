import { SPRITE_COLUMNS, validateGrid, type Grid } from './grid';

const E = '................';

export const HAT_ROWS = 6;
export const FACE_ROWS = 4;
export const NECK_ROWS = 4;
export const ARMBAND_COLUMNS = 4;
export const ARMBAND_ROWS = 4;

/** null은 "없음". 순서는 @deeri/shared의 CHARACTER_PARTS와 같아야 한다. */
type PartList = readonly (Grid | null)[];

const validated = (name: string, list: PartList, height: number): PartList =>
  list.map((rows, index) =>
    rows ? validateGrid(`${name}[${index}]`, rows, SPRITE_COLUMNS, height) : null,
  );

/** 모자: 마지막 행이 머리 꼭대기 행 위에 앉는다. */
export const HATS: PartList = validated(
  'hat',
  [
    null,
    [E, E, E, '.....KKKKKK.....', '....KWWWWWWK....', '....KKKKKKKKKK..'],
    [E, '.....KKKKKK.....', '.....KKKKKK.....', '.....KWWWWK.....', '.....KKKKKK.....', '...KKKKKKKKKK...'],
    [E, E, '....K..KK..K....', '....KWKWWKWK....', '....KWWWWWWK....', '....KKKKKKKK....'],
    [E, E, '.......KK.......', '.....KKKKKK.....', '....KWKWKWKK....', '....KKKKKKKK....'],
    [E, E, '.....KK..KK.....', '......KKKK......', '.......KK.......', '.......KK.......'],
  ],
  HAT_ROWS,
);

/** 얼굴: 둘째 행이 눈의 첫 행에 온다. */
export const FACES: PartList = validated(
  'face',
  [
    null,
    ['...KKKK..KKKK...', '...K..KKKK..K...', '...K..K..K..K...', '...KKKK..KKKK...'],
    ['..KKKKKKKKKKKK..', '...KWKK..KWKK...', '...KKKK..KKKK...', E],
  ],
  FACE_ROWS,
);

/** 목: 몸통의 ny 행에서 시작한다. */
export const NECKS: PartList = validated(
  'neck',
  [
    null,
    ['.....KK..KK.....', '.....KKKKKK.....', '.....KK..KK.....', E],
    ['.......KK.......', '......KKKK......', '......KKKK......', '.......KK.......'],
  ],
  NECK_ROWS,
);

export const ARMBAND_BADGE_COLUMNS = 9;
export const ARMBAND_BADGE_ROWS = 7;

/** "관리자" 라벨 옆에 따로 그리는 큰 완장. 이 크기에서는 "C"가 읽힌다. */
export const ARMBAND_BADGE: Grid = validateGrid(
  'armband-badge',
  [
    'KKKKKKKKK',
    'KYYYYYYYK',
    'KYYKKKYYK',
    'KYYKYYYYK',
    'KYYKKKYYK',
    'KYYYYYYYK',
    'KKKKKKKKK',
  ],
  ARMBAND_BADGE_COLUMNS,
  ARMBAND_BADGE_ROWS,
);

/** "복후비 관리자" 라벨 옆에 그리는 초록 완장. 모양은 주장 완장 배지와 같다. */
export const ARMBAND_BADGE_WELFARE: Grid = validateGrid(
  'armband-badge-welfare',
  ARMBAND_BADGE.map((row) => row.replaceAll('Y', 'G')),
  ARMBAND_BADGE_COLUMNS,
  ARMBAND_BADGE_ROWS,
);

/** "자산 관리자" 라벨 옆에 그리는 파란 완장. 모양은 주장 완장 배지와 같다. */
export const ARMBAND_BADGE_ASSET: Grid = validateGrid(
  'armband-badge-asset',
  ARMBAND_BADGE.map((row) => row.replaceAll('Y', 'B')),
  ARMBAND_BADGE_COLUMNS,
  ARMBAND_BADGE_ROWS,
);

/** "주차 관리자" 라벨 옆에 그리는 보라 완장. 모양은 주장 완장 배지와 같다. */
export const ARMBAND_BADGE_PARKING: Grid = validateGrid(
  'armband-badge-parking',
  ARMBAND_BADGE.map((row) => row.replaceAll('Y', 'P')),
  ARMBAND_BADGE_COLUMNS,
  ARMBAND_BADGE_ROWS,
);
