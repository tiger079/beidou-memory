import type { MemoryNetworkType } from '@shared/api.interface';

export const CONSTELLATION_ENTITY_COLOR = '#7fa8ff';
export const CONSTELLATION_SKILL_COLOR = '#f6a53a';
export const CONSTELLATION_HUB_COLOR = '#ffd58a';

export const CONSTELLATION_MEMORY_COLORS: Record<MemoryNetworkType, string> = {
  world_fact: '#4fd1e8',
  experience: '#8f7cff',
  observation: '#c58bff',
  mental_model: '#ff86b0',
};

export const CONSTELLATION_MEMORY_RADII: Record<MemoryNetworkType, number> = {
  world_fact: 3.5,
  experience: 4,
  observation: 4.5,
  mental_model: 5,
};

export const CONSTELLATION_LABEL_COLOR = '#b7c4dc';
export const CONSTELLATION_LABEL_FONT_SIZE = 11;
export const CONSTELLATION_LABEL_SCALE_START = 1.1;
export const CONSTELLATION_LABEL_SCALE_END = 1.9;
export const CONSTELLATION_LABEL_MAX_CHARS = 14;

export const CONSTELLATION_GLOW_RADIUS_RATIO = 2.6;
export const CONSTELLATION_GLOW_ALPHA = 0.26;
export const CONSTELLATION_CORE_HIGHLIGHT_ALPHA = 0.45;
export const CONSTELLATION_DIM_ALPHA = 0.1;

export type ConstellationDepth = 'far' | 'mid' | 'near';
export const CONSTELLATION_DEPTH_RADIUS: Record<ConstellationDepth, number> = {
  far: 2.8,
  mid: 4,
  near: 5.6,
};
export const CONSTELLATION_DEPTH_ALPHA: Record<ConstellationDepth, number> = {
  far: 0.32,
  mid: 0.58,
  near: 0.92,
};
export const CONSTELLATION_HUB_GLOW_RATIO = 0.05;
export const CONSTELLATION_GLOW_RADIUS_MIN = 10;
export const CONSTELLATION_GLOW_RADIUS_MAX = 30;
export const CONSTELLATION_FAR_EDGE_ALPHA = 0.06;

export const CONSTELLATION_EDGE_RGB = '150,170,220';
export const CONSTELLATION_ENTITY_EDGE_ALPHA = 0.45;
export const CONSTELLATION_MEMORY_EDGE_ALPHA = 0.32;
export const CONSTELLATION_EDGE_DIM_ALPHA = 0.03;
export const CONSTELLATION_EDGE_HOVER_COLOR = 'rgba(246,165,58,0.95)';
export const CONSTELLATION_ENTITY_EDGE_WIDTH = 1.3;
export const CONSTELLATION_MEMORY_EDGE_WIDTH = 0.9;
export const CONSTELLATION_EDGE_HOVER_WIDTH = 1.8;
export const CONSTELLATION_EDGE_CURVENESS = 0.08;

/** 实体关系四族边色（v3 实体页图例与画布共用；族来自 relations.link_family） */
export const CONSTELLATION_FAMILY_COLORS: Record<string, string> = {
  temporal: 'rgba(79,209,232,0.55)',
  semantic: 'rgba(143,124,255,0.55)',
  entity: 'rgba(246,165,58,0.45)',
  causal: 'rgba(197,139,255,0.5)',
};
export const CONSTELLATION_FAMILY_FALLBACK_COLOR = 'rgba(127,168,255,0.45)';

export const CONSTELLATION_LABEL_GRID_W = 96;
export const CONSTELLATION_LABEL_GRID_H = 16;
export const CONSTELLATION_ARROW_MIN_ZOOM = 0.6;
export const CONSTELLATION_ARROW_LENGTH = 5;
export const CONSTELLATION_PARTICLE_WIDTH = 2;
export const CONSTELLATION_PARTICLE_SPEED = 0.004;
export const CONSTELLATION_CLICK_ZOOM = 2.4;
export const CONSTELLATION_ZOOM_STEP = 1.4;

export const CONSTELLATION_HUB_TOP_N = 3;
export const CONSTELLATION_SKILL_MIN_RADIUS = 10;

export const CONSTELLATION_CHARGE_BASE = -160;
export const CONSTELLATION_CHARGE_PER_SQRT_DEGREE = -120;
export const CONSTELLATION_LINK_DISTANCE_BASE = 56;
export const CONSTELLATION_LINK_DISTANCE_PER_SQRT_DEGREE = 18;
export const CONSTELLATION_LINK_DISTANCE_MAX = 400;
export const CONSTELLATION_COLLIDE_PADDING = 4;
export const CONSTELLATION_EDGE_LIMIT = 120;
export const CONSTELLATION_EDGE_PER_NODE_LIMIT = 6;
export const CONSTELLATION_WARMUP_TICKS = 40;
export const CONSTELLATION_COOLDOWN_TICKS = 220;
export const CONSTELLATION_STATIC_WARMUP_TICKS = 260;
export const CONSTELLATION_FIT_PADDING = 48;

/** 图例项的语言无关标识：网络项与 common:network.* 的 key 同名，渲染处再 t() */
export type ConstellationLegendKey =
  | 'worldFact'
  | 'experience'
  | 'observation'
  | 'mentalModel'
  | 'entity'
  | 'skill';

export const CONSTELLATION_LEGEND: { key: ConstellationLegendKey; color: string }[] = [
  { key: 'worldFact', color: CONSTELLATION_MEMORY_COLORS.world_fact },
  { key: 'experience', color: CONSTELLATION_MEMORY_COLORS.experience },
  { key: 'observation', color: CONSTELLATION_MEMORY_COLORS.observation },
  { key: 'mentalModel', color: CONSTELLATION_MEMORY_COLORS.mental_model },
  { key: 'entity', color: CONSTELLATION_ENTITY_COLOR },
  { key: 'skill', color: CONSTELLATION_SKILL_COLOR },
];

export function constellationEntityRadius(refCount: number, maxRef: number): number {
  const ratio = maxRef > 0 ? refCount / maxRef : 0;
  return 6 + Math.sqrt(ratio) * 20;
}

export function constellationRgba(hex: string, alpha: number): string {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

export function constellationEdgeWidth(screenPx: number, zoom: number): number {
  return screenPx / Math.max(zoom, 0.15);
}

/** hub 出边按度数开方衰减；低度边保留可读性，高度边不糊成一片 */
export function constellationHubEdgeAlpha(base: number, degree: number): number {
  return Math.max(0.1, Math.min(0.45, base / Math.sqrt(Math.max(1, degree))));
}

export function constellationDepthRadius(depth: ConstellationDepth): number {
  return CONSTELLATION_DEPTH_RADIUS[depth];
}

export function constellationDepthAlpha(depth: ConstellationDepth): number {
  return CONSTELLATION_DEPTH_ALPHA[depth];
}

export function constellationHubGlowRadius(degree: number): number {
  return Math.max(
    CONSTELLATION_GLOW_RADIUS_MIN,
    Math.min(CONSTELLATION_GLOW_RADIUS_MAX, 8 + 2.2 * Math.sqrt(Math.max(0, degree))),
  );
}

export function constellationLabelFade(scale: number): number {
  const t = (scale - CONSTELLATION_LABEL_SCALE_START)
    / (CONSTELLATION_LABEL_SCALE_END - CONSTELLATION_LABEL_SCALE_START);
  return Math.max(0, Math.min(1, t));
}
