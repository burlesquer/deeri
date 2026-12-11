import { gridToPaths } from '../shared/sprite/grid';

/** 어두운 바탕화면에서도 보이도록 흰 테두리를 두른 "z" */
const Z_GLYPH = ['WWWWWW', 'WKKKKW', 'WWWKWW', 'WWKWWW', 'WKKKKW', 'WWWWWW'] as const;
const Z_SIZE = Z_GLYPH.length;
const Z_PATHS = gridToPaths(Z_GLYPH);
/** 차례로 떠오르는 z의 크기(1칸의 화면 픽셀 수): 위로 갈수록 커진다. */
const Z_SCALES = [2, 3, 4] as const;

/** 잠들 때 머리에서 하나씩 떠오르는 z. 움직임은 pet.css가 맡는다. */
export function SleepGlyphs() {
  return (
    <span className="pet-zs" aria-hidden="true">
      {Z_SCALES.map((scale, index) => (
        <svg
          key={scale}
          className="pet-z"
          data-z={index + 1}
          width={Z_SIZE * scale}
          height={Z_SIZE * scale}
          viewBox={`0 0 ${Z_SIZE} ${Z_SIZE}`}
          shapeRendering="crispEdges"
        >
          {Z_PATHS.map((path) => (
            <path key={path.fill} fill={path.fill} d={path.d} />
          ))}
        </svg>
      ))}
    </span>
  );
}
