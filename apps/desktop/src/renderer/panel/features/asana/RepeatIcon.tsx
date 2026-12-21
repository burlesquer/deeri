/** 반복 표시: 둥글게 도는 화살표. 10×10 1비트 그림이고 글자색을 따른다. */
const ROWS = [
  '......#...',
  '..######..',
  '.#....#...',
  '.#........',
  '.#........',
  '........#.',
  '........#.',
  '...#....#.',
  '..######..',
  '...#......',
] as const;
const SIZE = ROWS.length;
const PATH = ROWS.flatMap((row, y) => [...row].flatMap((cell, x) => (cell === '#' ? [`M${x} ${y}h1v1h-1z`] : []))).join('');

export function RepeatIcon() {
  return (
    <svg className="repeat-icon" width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`} shapeRendering="crispEdges" aria-hidden="true">
      <path fill="currentColor" d={PATH} />
    </svg>
  );
}
