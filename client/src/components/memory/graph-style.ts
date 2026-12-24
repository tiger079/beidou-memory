export const ENTITY_EDGE_COLOR = '#EAB308';
export const ENTITY_EDGE_OPACITY = 0.15;
export const MEMORY_EDGE_COLOR = '#A1A1AA';
export const MEMORY_EDGE_OPACITY = 0.35;

export const GRAPH_TEXT_MUTED = '#A1A1AA';
export const GRAPH_TEXT_STRONG = '#E4E4E7';
export const GRAPH_INACTIVE_COLOR = '#3F3F46';

export const ENTITY_GRAPH_TOOLTIP_BACKGROUND = '#18181B';
export const ENTITY_GRAPH_TOOLTIP_BORDER = '#3F3F46';
export const MEMORY_GRAPH_TOOLTIP_BACKGROUND = '#111827';
export const MEMORY_GRAPH_TOOLTIP_BORDER = '#273244';

export const ENTITY_GRAPH_LABEL_FONT_SIZE = 11;
export const ENTITY_GRAPH_EDGE_LABEL_FONT_SIZE = 10;
export const MEMORY_GRAPH_LABEL_FONT_SIZE = 10;

export const ENTITY_GRAPH_EDGE_COLOR = '#3F3F46';
export const ENTITY_GRAPH_EDGE_WIDTH = 1;
export const GRAPH_EDGE_CURVENESS = 0.1;
export const GRAPH_EDGE_DEFAULT_OPACITY = 0.35;

export const ENTITY_NODE_COLOR = '#22D3EE';
export const ENTITY_NODE_BORDER_COLOR = '#0E7490';
export const MEMORY_NODE_SIZE = 18;

export const GRAPH_ENTITY_COLOR = '#0FA2E6';
export const GRAPH_SKILL_COLOR = '#34D399';
export const SKILL_NODE_MIN_SIZE = 16;

export const GRAPH_CATEGORIES: { name: string; color: string }[] = [
  { name: '世界事实', color: '#67E8F9' },
  { name: '经验', color: '#A5B4FC' },
  { name: '观察', color: '#FDE68A' },
  { name: '心智模型', color: '#F0ABFC' },
  { name: '实体', color: GRAPH_ENTITY_COLOR },
  { name: '技能卡', color: GRAPH_SKILL_COLOR },
];

export const GRAPH_FORCE: {
  initLayout: 'none' | 'circular';
  repulsion: number[];
  gravity: number;
  edgeLength: number[];
  friction: number;
} = {
  initLayout: 'circular',
  repulsion: [20, 150],
  gravity: 0.1,
  edgeLength: [40, 100],
  friction: 0.6,
};

export const ENTITY_GRAPH_FORCE: typeof GRAPH_FORCE = {
  initLayout: 'circular',
  repulsion: [55, 140],
  gravity: 0.035,
  edgeLength: [70, 180],
  friction: 0.6,
};

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function entitySymbolSize(refCount: number, maxRef: number): number {
  const ratio = maxRef > 0 ? refCount / maxRef : 0;
  return Math.round(10 + Math.sqrt(ratio) * 24);
}

export function entityLabelTopThreshold(
  refCounts: number[],
  topN = 15,
): number {
  if (refCounts.length <= topN) return 0;
  const sorted: number[] = [...refCounts].sort((a, b) => b - a);
  return sorted[topN - 1];
}