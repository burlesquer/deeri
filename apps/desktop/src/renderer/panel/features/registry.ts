import type { ComponentType } from 'react';
import type { FeatureId } from '../../../common/routes';
import type { IconName } from '../../shared/sprite/icons';
import { PlaceholderScreen, type PlaceholderScreenProps } from './placeholder/PlaceholderScreen';

export interface FeatureDefinition {
  id: FeatureId;
  /** 메뉴 칩과 패널 제목에 쓰는 이름 */
  label: string;
  icon: IconName;
  description: string;
  /** 실제 기능을 만들면 이 컴포넌트만 바꿔 끼운다. */
  component: ComponentType<PlaceholderScreenProps>;
}

/**
 * 아직 준비 중인 업무 기능의 레지스트리. 배열 순서가 메뉴 순서다. (슬랙 요약은 아직 넣지 않는다.)
 * 복리후생비, 아사나, 메일플러그, 팀 자산은 실제 기능이 붙어 여기서 빠졌다: 메뉴는 pet/menu-items.ts, 화면은 features 아래 각 폴더에 있다.
 */
export const FEATURES: readonly FeatureDefinition[] = [];

export const findFeature = (id: FeatureId): FeatureDefinition | undefined =>
  FEATURES.find((feature) => feature.id === id);
