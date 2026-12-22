import type { Character } from '@deeri/shared';
import { useMemo, type CSSProperties, type ReactNode } from 'react';
import { composeCharacter, NO_ARMBANDS, type ArmbandFlags, type SpriteLayer } from './compose';
import type { PathLayer } from './grid';
import './sprite.css';

export interface CharacterSpriteProps {
  character: Character;
  /** 채울 완장: 팀 관리자(노랑), 복후비 관리자(초록). 둘 다일 수 있다. */
  armbands?: ArmbandFlags;
  /** 스프라이트 1칸의 화면 픽셀 수 (정수) */
  scale?: number;
  /** 둥실둥실 떠 있는 움직임 */
  float?: boolean;
  /** 눈 깜빡임 */
  blink?: boolean;
  /** 주면 이미지로 읽히고, 없으면 장식으로 숨겨진다. */
  label?: string;
  /** 캐릭터 위에 덧그릴 것(svg 요소, 좌표는 스프라이트 칸). 캐릭터와 함께 떠다니고, 캔버스 밖으로 나가도 잘리지 않는다. */
  children?: ReactNode;
}

const DEFAULT_SCALE = 6;

const Paths = ({ paths }: { paths: readonly PathLayer[] }) => (
  <>
    {paths.map((path) => (
      <path key={path.fill} fill={path.fill} d={path.d} />
    ))}
  </>
);

function Layer({ layer, blink }: { layer: SpriteLayer; blink: boolean }) {
  const frames =
    blink && layer.blinkPaths ? (
      <>
        <g className="sprite-frame-open">
          <Paths paths={layer.paths} />
        </g>
        <g className="sprite-frame-closed">
          <Paths paths={layer.blinkPaths} />
        </g>
      </>
    ) : (
      <Paths paths={layer.paths} />
    );
  return (
    <g data-layer={layer.id} transform={`translate(${layer.x} ${layer.y})`}>
      {frames}
    </g>
  );
}

export function CharacterSprite({
  character,
  armbands = NO_ARMBANDS,
  scale = DEFAULT_SCALE,
  float = false,
  blink = true,
  label,
  children,
}: CharacterSpriteProps) {
  const px = Math.max(1, Math.round(scale));
  const { admin, welfare, asset, parking, report } = armbands;
  const composed = useMemo(
    () => composeCharacter(character, { armbands: { admin, welfare, asset, parking, report } }),
    [character, admin, welfare, asset, parking, report],
  );
  // 둥실 애니메이션의 한 걸음이 스프라이트 1칸이 되도록 배율을 CSS로 넘긴다.
  const style = { '--sprite-px': `${px}px` } as CSSProperties;

  return (
    <svg
      className={float ? 'sprite sprite-float' : 'sprite'}
      style={style}
      width={composed.width * px}
      height={composed.height * px}
      viewBox={`0 0 ${composed.width} ${composed.height}`}
      shapeRendering="crispEdges"
      overflow={children ? 'visible' : undefined}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      {composed.layers.map((layer) => (
        <Layer key={layer.id} layer={layer} blink={blink} />
      ))}
      {children}
    </svg>
  );
}
