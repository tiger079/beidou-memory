import type { StarEdge } from '@/data/beidou';
import { BEIDOU_COLORS } from '@/styles/beidouColors';

export type StarEdgeFamily = 'temporal' | 'semantic' | 'entity' | 'causal';

export interface StarEdgeFamilyMeta {
  label: string;
  color: string;
  dashArray: string;
  dashSize: number;
  gapSize: number;
  opacity: number;
}

export const STAR_EDGE_FAMILY_META: Record<
  StarEdgeFamily,
  StarEdgeFamilyMeta
> = {
  temporal: {
    label: '时序',
    color: BEIDOU_COLORS.fgMuted,
    dashArray: '5 4',
    dashSize: 0.22,
    gapSize: 0.14,
    opacity: 0.46,
  },
  semantic: {
    label: '语义',
    color: BEIDOU_COLORS.fg,
    dashArray: '0',
    dashSize: 0,
    gapSize: 0,
    opacity: 0.38,
  },
  entity: {
    label: '实体',
    color: BEIDOU_COLORS.accent,
    dashArray: '1 3',
    dashSize: 0.05,
    gapSize: 0.16,
    opacity: 0.46,
  },
  causal: {
    label: '因果',
    color: BEIDOU_COLORS.accentSoft,
    dashArray: '10 4',
    dashSize: 0.4,
    gapSize: 0.12,
    opacity: 0.5,
  },
};

// 展示层映射：不改动 data/beidou.ts 的 11 个节点与 10 条连线拓扑。
const EDGE_FAMILY_BY_PAIR: Record<string, StarEdgeFamily> = {
  'fw->egress': 'semantic',
  'fw->blockFlow': 'causal',
  'blockFlow->opmanager': 'entity',
  'blockFlow->blockTable': 'semantic',
  'blockFlow->ubuntu': 'entity',
  'ubuntu->inspection': 'temporal',
  'ubuntu->envSensor': 'entity',
  'envSensor->ups': 'entity',
  'blockFlow->skill': 'causal',
  'skill->weekly': 'temporal',
};

export const STAR_EDGE_FAMILY_ORDER: StarEdgeFamily[] = [
  'temporal',
  'semantic',
  'entity',
  'causal',
];

export function getStarEdgeFamily(edge: StarEdge): StarEdgeFamily {
  return EDGE_FAMILY_BY_PAIR[`${edge.from}->${edge.to}`] ?? 'semantic';
}
