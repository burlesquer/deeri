import { gridToPaths } from './grid';
import { ICON_SIZE, ICONS, type IconName } from './icons';
import type { ArmbandKind } from './armbands';
import {
  ARMBAND_BADGE,
  ARMBAND_BADGE_ASSET,
  ARMBAND_BADGE_COLUMNS,
  ARMBAND_BADGE_PARKING,
  ARMBAND_BADGE_REPORT,
  ARMBAND_BADGE_ROWS,
  ARMBAND_BADGE_WELFARE,
} from './parts';
import './sprite.css';

const DEFAULT_ICON_SCALE = 3;

/** 8×8 1비트 아이콘. 잉크는 글자색, 채움은 --icon-fill을 따른다. */
export function PixelIcon({ name, scale = DEFAULT_ICON_SCALE }: { name: IconName; scale?: number }) {
  const icon = ICONS[name];
  return (
    <svg
      className="pixel-icon"
      width={ICON_SIZE * scale}
      height={ICON_SIZE * scale}
      viewBox={`0 0 ${ICON_SIZE} ${ICON_SIZE}`}
      shapeRendering="crispEdges"
      aria-hidden="true"
    >
      {icon.fill && <path className="pixel-icon-fill" d={icon.fill} />}
      <path className="pixel-icon-ink" d={icon.ink} />
    </svg>
  );
}

export type { ArmbandKind } from './armbands';

const BADGE_PATHS: Readonly<Record<ArmbandKind, ReturnType<typeof gridToPaths>>> = {
  admin: gridToPaths(ARMBAND_BADGE),
  welfare: gridToPaths(ARMBAND_BADGE_WELFARE),
  asset: gridToPaths(ARMBAND_BADGE_ASSET),
  parking: gridToPaths(ARMBAND_BADGE_PARKING),
  report: gridToPaths(ARMBAND_BADGE_REPORT),
};

export interface ArmbandBadgeProps {
  /** admin은 팀 관리자의 노란 완장, welfare는 복후비 관리자의 초록 완장, asset은 자산 관리자의 파란 완장,
   * parking은 주차 관리자의 보라 완장, report는 주간보고서 관리자의 빨간 완장 */
  kind?: ArmbandKind;
  scale?: number;
}

/** 완장을 크게 그린 배지. 색만으로 구분하지 않도록 항상 옆에 역할 이름을 함께 쓴다. */
export function ArmbandBadge({ kind = 'admin', scale = DEFAULT_ICON_SCALE }: ArmbandBadgeProps) {
  return (
    <svg
      className="pixel-icon"
      width={ARMBAND_BADGE_COLUMNS * scale}
      height={ARMBAND_BADGE_ROWS * scale}
      viewBox={`0 0 ${ARMBAND_BADGE_COLUMNS} ${ARMBAND_BADGE_ROWS}`}
      shapeRendering="crispEdges"
      aria-hidden="true"
    >
      {BADGE_PATHS[kind].map((path) => (
        <path key={path.fill} fill={path.fill} d={path.d} />
      ))}
    </svg>
  );
}
