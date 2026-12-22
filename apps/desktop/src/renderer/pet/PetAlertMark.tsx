import { ACCENT, INK } from '../shared/sprite/grid';

/** 표시의 한 칸은 화면 2px이다: 캐릭터 한 칸(6px)의 1/3. */
const CELLS_PER_SPRITE_CELL = 3;
/** 몸통 왼쪽 위 바깥. 캐릭터 칸으로 왼쪽 -4px, 위에서 26px 자리(어느 몸통·모자와도 겹치지 않는다). */
const LEFT = -4 / 6;
const TOP = 26 / 6;

/**
 * 메뉴를 접어 둔 동안 알림이 있음을 알리는, 상자 없는 느낌표. 긴 획과 점 사이를 한 칸 띄운다.
 * 캐릭터 스프라이트(svg) 안에 그린다: 캐릭터와 같은 박자로 같이 떠다니고, 캐릭터의 크기 단계도 함께 따른다.
 */
export function PetAlertMark() {
  return (
    <g data-layer="alert" transform={`translate(${LEFT} ${TOP}) scale(${1 / CELLS_PER_SPRITE_CELL})`}>
      <rect x={0} y={0} width={5} height={6} fill={INK} />
      <rect x={1} y={1} width={3} height={4} fill={ACCENT} />
      <rect x={0} y={7} width={5} height={4} fill={INK} />
      <rect x={1} y={8} width={3} height={2} fill={ACCENT} />
    </g>
  );
}
