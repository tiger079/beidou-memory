import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { useTranslation } from 'react-i18next';
import ForceGraph2D from 'react-force-graph-2d';
import type {
  ForceGraphMethods,
  LinkObject,
  NodeObject,
} from 'react-force-graph-2d';
import { forceCollide } from 'd3-force-3d';
import { Maximize, Minus, Plus } from 'lucide-react';
import { Card, CardContent } from '@client/src/components/ui/card';
import { Skeleton } from '@client/src/components/ui/skeleton';
import { Button } from '@client/src/components/ui/button';
import { useMotionDisabled } from '@client/src/platform/motion-preference';
import { useAdaptiveQuality } from '@client/src/components/use-adaptive-quality';
import {
  CONSTELLATION_ARROW_LENGTH,
  CONSTELLATION_ARROW_MIN_ZOOM,
  CONSTELLATION_CHARGE_BASE,
  CONSTELLATION_CHARGE_PER_SQRT_DEGREE,
  CONSTELLATION_CLICK_ZOOM,
  CONSTELLATION_COLLIDE_PADDING,
  CONSTELLATION_COOLDOWN_TICKS,
  CONSTELLATION_CORE_HIGHLIGHT_ALPHA,
  CONSTELLATION_EDGE_CURVENESS,
  CONSTELLATION_EDGE_DIM_ALPHA,
  CONSTELLATION_EDGE_HOVER_COLOR,
  CONSTELLATION_EDGE_HOVER_WIDTH,
  CONSTELLATION_EDGE_RGB,
  CONSTELLATION_EDGE_LIMIT,
  CONSTELLATION_EDGE_PER_NODE_LIMIT,
  CONSTELLATION_ENTITY_EDGE_WIDTH,
  CONSTELLATION_FIT_PADDING,
  CONSTELLATION_FAR_EDGE_ALPHA,
  CONSTELLATION_HUB_GLOW_RATIO,
  CONSTELLATION_FAMILY_COLORS,
  CONSTELLATION_FAMILY_FALLBACK_COLOR,
  CONSTELLATION_LABEL_COLOR,
  CONSTELLATION_LABEL_FONT_SIZE,
  CONSTELLATION_LABEL_MAX_CHARS,
  CONSTELLATION_LEGEND,
  CONSTELLATION_LINK_DISTANCE_BASE,
  CONSTELLATION_LINK_DISTANCE_MAX,
  CONSTELLATION_LINK_DISTANCE_PER_SQRT_DEGREE,
  CONSTELLATION_MEMORY_EDGE_ALPHA,
  CONSTELLATION_MEMORY_EDGE_WIDTH,
  CONSTELLATION_PARTICLE_SPEED,
  CONSTELLATION_PARTICLE_WIDTH,
  CONSTELLATION_STATIC_WARMUP_TICKS,
  CONSTELLATION_WARMUP_TICKS,
  CONSTELLATION_ZOOM_STEP,
  constellationDepthAlpha,
  constellationDepthRadius,
  constellationEdgeWidth,
  constellationHubEdgeAlpha,
  constellationHubGlowRadius,
  constellationLabelFade,
  constellationRgba,
} from '@client/src/components/memory/constellation-style';
import type {
  ConstellationDepth,
  ConstellationLegendKey,
} from '@client/src/components/memory/constellation-style';
import { escapeHtml } from '@client/src/components/memory/graph-style';
import {
  CONSTELLATION_NETWORK_KEYS,
  EMPTY_CONSTELLATION,
  useConstellationData,
} from '@client/src/components/memory/use-constellation-data';
import type {
  ConstellationLink,
  ConstellationNode,
} from '@client/src/components/memory/use-constellation-data';

type FgNode = NodeObject<ConstellationNode>;
type FgLink = LinkObject<ConstellationNode, ConstellationLink>;
type FgMethods = ForceGraphMethods<ConstellationNode, ConstellationLink>;

interface ConstellationGraphProps {
  bankId: string;
  variant?: 'memories' | 'entities';
  /** 实体页是否把记忆节点也画进图；缺省实体图只看实体 */
  withMemories?: boolean;
  /** 点击节点后的联动回调（v3 实体页右侧面板用） */
  onNodeSelect?: (node: ConstellationNode) => void;
}

const hashDisplayFingerprint = (value: string): string => {
  let hash = 2_166_136_261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16_777_619);
  }
  return (hash >>> 0).toString(36);
};

function linkEndId(end: string | number | FgNode | undefined): string {
  if (end !== null && typeof end === 'object') return String(end.id);
  return String(end);
}

function degreeOf(end: string | number | FgNode | undefined): number {
  return end !== null && typeof end === 'object' ? end.degree : 0;
}

function endNode(end: string | number | FgNode | undefined): FgNode | null {
  return end !== null && typeof end === 'object' ? end : null;
}

/** 节点归属的图例项 key（语言无关），用于图例显隐与标签过滤 */
function legendKeyOfNode(node: ConstellationNode): ConstellationLegendKey {
  if (node.kind === 'memory' && node.network !== undefined) {
    return CONSTELLATION_NETWORK_KEYS[node.network];
  }
  return node.kind === 'skill' ? 'skill' : 'entity';
}

/** 按两端引用热度选边；同时限制单节点边数，避免 hub 独占全部席位。 */
function selectEntityLinks(
  links: ConstellationLink[],
  byId: Map<string, ConstellationNode>,
  limit: number,
  perNodeLimit: number,
): ConstellationLink[] {
  const heatOf = (link: ConstellationLink): number =>
    (byId.get(linkEndId(link.source))?.refCount ?? 0)
    + (byId.get(linkEndId(link.target))?.refCount ?? 0);
  const sorted = [...links].sort(
    (a: ConstellationLink, b: ConstellationLink) =>
      heatOf(b) - heatOf(a)
      || linkEndId(a.source).localeCompare(linkEndId(b.source))
      || linkEndId(a.target).localeCompare(linkEndId(b.target)),
  );
  const picked: ConstellationLink[] = [];
  const used: Map<string, number> = new Map();
  for (const link of sorted) {
    if (picked.length >= limit) break;
    const source = linkEndId(link.source);
    const target = linkEndId(link.target);
    if ((used.get(source) ?? 0) >= perNodeLimit) continue;
    if ((used.get(target) ?? 0) >= perNodeLimit) continue;
    used.set(source, (used.get(source) ?? 0) + 1);
    used.set(target, (used.get(target) ?? 0) + 1);
    picked.push(link);
  }
  return picked;
}

const particleWidth = (): number => CONSTELLATION_PARTICLE_WIDTH;
const particleSpeed = (): number => CONSTELLATION_PARTICLE_SPEED;
const particleColor = (): string => CONSTELLATION_EDGE_HOVER_COLOR;

const TOOLTIP_BOX = 'max-width:320px;border-radius:6px;border:1px solid #22304a;'
  + 'background:#101828;padding:8px 12px;font-size:12px;color:#dfe7f5;';

const GLOW_SPRITE_SIZE = 128;
const GLOW_SPRITE_RADIUS = GLOW_SPRITE_SIZE / 2;

/** 一次性把径向光晕栅格化；绘制时只 drawImage，不再每帧建 gradient。 */
const createGlowSprite = (color: string): HTMLCanvasElement => {
  const sprite = document.createElement('canvas');
  sprite.width = GLOW_SPRITE_SIZE;
  sprite.height = GLOW_SPRITE_SIZE;
  const context = sprite.getContext('2d');
  if (!context) return sprite;
  const gradient = context.createRadialGradient(
    GLOW_SPRITE_RADIUS,
    GLOW_SPRITE_RADIUS,
    0,
    GLOW_SPRITE_RADIUS,
    GLOW_SPRITE_RADIUS,
    GLOW_SPRITE_RADIUS,
  );
  gradient.addColorStop(0, constellationRgba(color, 0.5));
  gradient.addColorStop(0.2, constellationRgba(color, 0.22));
  gradient.addColorStop(0.58, constellationRgba(color, 0.06));
  gradient.addColorStop(1, constellationRgba(color, 0));
  context.fillStyle = gradient;
  context.fillRect(0, 0, GLOW_SPRITE_SIZE, GLOW_SPRITE_SIZE);
  return sprite;
};

const ConstellationGraph = ({
  bankId,
  variant = 'memories',
  withMemories,
  onNodeSelect,
}: ConstellationGraphProps) => {
  const isEntities = variant === 'entities';
  const { t } = useTranslation('graph');
  const graphWithMemories = withMemories ?? !isEntities;
  const { data, isLoading, errorMessage, refetch } = useConstellationData(
    bankId,
    graphWithMemories,
  );
  const motionDisabled = useMotionDisabled();
  const [showAllEdges, setShowAllEdges] = useState(false);
  const [layoutResetKey, setLayoutResetKey] = useState(0);
  const coordsRef = useRef<Map<string, { x: number; y: number }>>(new Map());
  const layoutResetPendingRef = useRef(false);
  const layoutResetAttemptsRef = useRef(0);
  const displayData = useMemo(() => {
    if (!isEntities || !data) return data;
    const byId = new Map<string, ConstellationNode>(
      data.nodes.map((node: ConstellationNode) => [node.id, node]),
    );
    const entityNodes = data.nodes
      .filter((node: ConstellationNode) => node.kind !== 'memory')
      .sort((a: ConstellationNode, b: ConstellationNode) => b.degree - a.degree)
      .slice(0, 64);
    const memoryNodes = data.nodes
      .filter((node: ConstellationNode) => node.kind === 'memory')
      .sort((a: ConstellationNode, b: ConstellationNode) => b.degree - a.degree)
      .slice(0, 32);
    const selectedLinks: ConstellationLink[] = isEntities && !showAllEdges
      ? selectEntityLinks(
          data.links,
          byId,
          CONSTELLATION_EDGE_LIMIT,
          CONSTELLATION_EDGE_PER_NODE_LIMIT,
        )
      : data.links;
    const keep = new Set<string>();
    if (!isEntities || showAllEdges) {
      [...entityNodes, ...memoryNodes].forEach((node: ConstellationNode) => {
        keep.add(node.id);
      });
    }
    const nodeLimit = isEntities && showAllEdges ? 500 : 160;
    selectedLinks.forEach((link: ConstellationLink) => {
      if (keep.size >= nodeLimit) return;
      keep.add(linkEndId(link.source));
      keep.add(linkEndId(link.target));
    });
    const nodes = [...keep]
      .map((id: string) => byId.get(id))
      .filter((node: ConstellationNode | undefined): node is ConstellationNode => node !== undefined)
      .map((node: ConstellationNode) => {
        const next = node.kind === 'memory'
          ? { ...node, r: Math.max(5, node.r * 1.5) }
          : node;
        const cached = coordsRef.current.get(node.id);
        return cached ? { ...next, x: cached.x, y: cached.y } : next;
      })
      .slice(0, nodeLimit);
    const links = selectedLinks.filter(
      (link: ConstellationLink) =>
        keep.has(linkEndId(link.source)) && keep.has(linkEndId(link.target)),
    );
    const entityCount = nodes.filter(
      (node: ConstellationNode) => node.kind !== 'memory',
    ).length;
    const memoryCount = nodes.length - entityCount;
    return {
      ...data,
      nodes,
      links,
      counts: {
        entities: entityCount,
        relations: links.length,
        memories: memoryCount,
      },
    };
  }, [data, isEntities, showAllEdges, layoutResetKey]);

  const displayFingerprint = useMemo(() => {
    if (!displayData) return '';
    const nodes = displayData.nodes.map((node: ConstellationNode) => node.id).sort();
    const links = displayData.links.map((link: ConstellationLink) =>
      `${linkEndId(link.source)}|${linkEndId(link.target)}|${link.kind}|${link.relation ?? ''}`,
    ).sort();
    return `${nodes.length}:${links.length}:${hashDisplayFingerprint(`${nodes.join(',')}|${links.join(',')}`)}`;
  }, [displayData]);

  const labelIds = useMemo(() => {
    if (!displayData) return new Set<string>();
    return new Set<string>(
      [...displayData.nodes]
        .sort((a: ConstellationNode, b: ConstellationNode) => b.degree - a.degree)
        .slice(0, 14)
        .map((node: ConstellationNode) => node.id),
    );
  }, [displayData]);

  const depthById = useMemo<Map<string, ConstellationDepth>>(() => {
    const result = new Map<string, ConstellationDepth>();
    if (!displayData) return result;
    const sorted = [...displayData.nodes].sort(
      (a: ConstellationNode, b: ConstellationNode) =>
        b.degree - a.degree || (b.refCount ?? 0) - (a.refCount ?? 0),
    );
    const nearEnd = Math.max(1, Math.ceil(sorted.length * 0.25));
    const midEnd = Math.max(nearEnd + 1, Math.ceil(sorted.length * 0.7));
    sorted.forEach((node: ConstellationNode, index: number) => {
      result.set(node.id, index < nearEnd ? 'near' : index < midEnd ? 'mid' : 'far');
    });
    return result;
  }, [displayData]);

  const glowIds = useMemo<Set<string>>(() => {
    if (!displayData) return new Set<string>();
    const count = Math.max(1, Math.ceil(displayData.nodes.length * CONSTELLATION_HUB_GLOW_RATIO));
    return new Set<string>(
      [...displayData.nodes]
        .sort((a: ConstellationNode, b: ConstellationNode) =>
          b.degree - a.degree || (b.refCount ?? 0) - (a.refCount ?? 0))
        .slice(0, count)
        .map((node: ConstellationNode) => node.id),
    );
  }, [displayData]);

  // 内容层（构图重）：允许停帧，阈值与装饰层分开；v1.94.4 起可回升
  const { quality } = useAdaptiveQuality(!motionDisabled, 'content');
  const staticMode = motionDisabled || quality === 'static';
  const effectsOff = motionDisabled || quality !== 'high';
  const glowSpritesRef = useRef<Map<string, HTMLCanvasElement>>(new Map());
  const getGlowSprite = useCallback((color: string): HTMLCanvasElement => {
    const cached = glowSpritesRef.current.get(color);
    if (cached) return cached;
    const sprite = createGlowSprite(color);
    glowSpritesRef.current.set(color, sprite);
    return sprite;
  }, []);

  const requestLayoutReset = useCallback((): void => {
    if (layoutResetPendingRef.current) return;
    if (layoutResetAttemptsRef.current >= 2) return;
    layoutResetAttemptsRef.current += 1;
    layoutResetPendingRef.current = true;
    coordsRef.current.clear();
    appliedFingerprintRef.current = '';
    setForcesReady(false);
    window.setTimeout(() => {
      layoutResetPendingRef.current = false;
      setLayoutResetKey((value: number) => value + 1);
    }, 0);
  }, []);

  const fgRef = useRef<FgMethods | undefined>(undefined);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const parallaxRef = useRef<HTMLDivElement | null>(null);
  const parallaxTargetRef = useRef({ x: 0, y: 0 });
  const parallaxCurrentRef = useRef({ x: 0, y: 0 });
  const parallaxRafRef = useRef(0);
  const appliedFingerprintRef = useRef('');
  const autoFittedRef = useRef(false);
  const userInteractedRef = useRef(false);
  const labelBoxesRef = useRef<
    Array<{ left: number; top: number; right: number; bottom: number }>
  >([]);
  const labelCountRef = useRef(0);
  const [ready, setReady] = useState(false);
  const [forcesReady, setForcesReady] = useState(false);
  const [size, setSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [hoverNode, setHoverNode] = useState<FgNode | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [hiddenKeys, setHiddenKeys] = useState<Set<ConstellationLegendKey>>(new Set());

  useEffect(() => {
    coordsRef.current.clear();
    appliedFingerprintRef.current = '';
    autoFittedRef.current = false;
    userInteractedRef.current = false;
    layoutResetAttemptsRef.current = 0;
  }, [bankId]);

  useEffect(() => {
    setReady(true);
  }, []);

  useEffect(() => {
    const el = wrapperRef.current;
    if (!el) return;
    const observer = new ResizeObserver((entries: ResizeObserverEntry[]) => {
      const rect = entries[0]?.contentRect;
      if (rect) setSize({ w: rect.width, h: rect.height });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [data, isLoading, errorMessage]);

  useEffect(() => {
    if (!ready || size.w === 0 || !displayFingerprint) return;
    if (appliedFingerprintRef.current === displayFingerprint) return;
    const fg = fgRef.current;
    if (!fg) return;
    const previousFingerprint = appliedFingerprintRef.current;
    appliedFingerprintRef.current = displayFingerprint;
    if (previousFingerprint !== '') layoutResetAttemptsRef.current = 0;
    fg.d3Force('charge')?.strength((n: FgNode) =>
      CONSTELLATION_CHARGE_BASE
      + CONSTELLATION_CHARGE_PER_SQRT_DEGREE * Math.sqrt(Math.max(0, n.degree)));
    fg.d3Force('link')?.distance((l: FgLink) => {
      const degree = Math.max(degreeOf(l.source), degreeOf(l.target));
      return Math.min(
        CONSTELLATION_LINK_DISTANCE_MAX,
        CONSTELLATION_LINK_DISTANCE_BASE
        + CONSTELLATION_LINK_DISTANCE_PER_SQRT_DEGREE * Math.sqrt(degree),
      );
    });
    fg.d3Force('link')?.strength((l: FgLink) => {
      const degree = Math.max(degreeOf(l.source), degreeOf(l.target));
      return 1 / Math.max(1, Math.min(degree, 24));
    });
    const collide: (alpha: number) => void = forceCollide<FgNode>(
      (n: FgNode) => n.r + CONSTELLATION_COLLIDE_PADDING,
    ).iterations(2);
    fg.d3Force('collide', collide);
    setForcesReady(true);
  }, [displayFingerprint, ready, size.w, layoutResetKey]);

  const visibleIds = useMemo<Set<string> | null>(() => {
    if (!data || hiddenKeys.size === 0) return null;
    const set = new Set<string>();
    for (const n of data.nodes) {
      if (!hiddenKeys.has(legendKeyOfNode(n))) set.add(n.id);
    }
    return set;
  }, [data, hiddenKeys]);

  const nodeVisible = useCallback((n: FgNode) => (
    visibleIds === null || visibleIds.has(n.id)
  ), [visibleIds]);

  const activeConnectionId = hoverNode?.id ?? selectedNodeId;

  const linkVisible = useCallback((l: FgLink) => {
    const source = linkEndId(l.source);
    const target = linkEndId(l.target);
    if (visibleIds !== null && (!visibleIds.has(source) || !visibleIds.has(target))) {
      return false;
    }
    if (activeConnectionId && (source === activeConnectionId || target === activeConnectionId)) {
      return true;
    }
    return !(
      depthById.get(source) === 'far' && depthById.get(target) === 'far'
    );
  }, [activeConnectionId, depthById, visibleIds]);

  const toggleLegend = useCallback((key: ConstellationLegendKey) => {
    setHiddenKeys((prev: Set<ConstellationLegendKey>) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  const legendLabel = useCallback(
    (key: ConstellationLegendKey): string =>
      (key === 'entity' || key === 'skill'
        ? t(`legend.${key}`)
        : t(`common:network.${key}`)),
    [t],
  );

  const neighbors = useMemo<Set<string> | null>(() => {
    if (!hoverNode || !data) return null;
    const set = new Set<string>([hoverNode.id]);
    for (const l of data.links) {
      const s = linkEndId(l.source);
      const target = linkEndId(l.target);
      if (s === hoverNode.id) set.add(target);
      if (target === hoverNode.id) set.add(s);
    }
    return set;
  }, [hoverNode, data]);

  const paintNode = useCallback((node: FgNode, ctx: CanvasRenderingContext2D, scale: number) => {
    if (
      (node.x !== undefined && !Number.isFinite(node.x))
      || (node.y !== undefined && !Number.isFinite(node.y))
    ) {
      requestLayoutReset();
      return;
    }
    const x = node.x ?? 0;
    const y = node.y ?? 0;
    if (node.x !== undefined && node.y !== undefined) {
      coordsRef.current.set(node.id, { x, y });
    }
    const depth: ConstellationDepth = depthById.get(node.id) ?? 'mid';
    const forced = hoverNode?.id === node.id || selectedNodeId === node.id;
    const dimmed = neighbors !== null && !neighbors.has(node.id);
    const alpha = (forced ? 0.95 : constellationDepthAlpha(depth))
      * (dimmed ? 0.35 : 1);
    const zoom = Math.max(scale, 0.01);
    const kindBoost = node.kind === 'skill' ? 1.2 : node.hub ? 0.8 : 0;
    const radius = (forced
      ? Math.max(7, constellationDepthRadius(depth) + kindBoost)
      : constellationDepthRadius(depth) + kindBoost) / zoom;
    const glowEnabled = !staticMode && (glowIds.has(node.id) || forced);

    if (glowEnabled) {
      const glowR = constellationHubGlowRadius(node.degree) / zoom;
      const sprite = getGlowSprite(node.color);
      ctx.globalAlpha = alpha * (forced ? 0.78 : quality === 'low' ? 0.3 : 0.5);
      ctx.drawImage(sprite, x - glowR, y - glowR, glowR * 2, glowR * 2);
    }

    ctx.globalAlpha = alpha;
    ctx.fillStyle = node.color;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
    if (depth === 'near' || forced) {
      ctx.fillStyle = `rgba(255,255,255,${CONSTELLATION_CORE_HIGHLIGHT_ALPHA})`;
      ctx.beginPath();
      ctx.arc(x, y, radius * 0.4, 0, Math.PI * 2);
      ctx.fill();
    }

    const labelable = !isEntities || labelIds.has(node.id) || forced;
    if (!labelable) {
      ctx.globalAlpha = 1;
      return;
    }
    const fade = node.hub || forced || node.kind === 'skill' || labelIds.has(node.id)
      ? Math.max(0.9, constellationLabelFade(scale))
      : constellationLabelFade(scale);
    if (fade > 0.02) {
      const text = node.label.length > CONSTELLATION_LABEL_MAX_CHARS
        ? `${node.label.slice(0, CONSTELLATION_LABEL_MAX_CHARS)}…`
        : node.label;
      const fontSize = CONSTELLATION_LABEL_FONT_SIZE / scale;
      ctx.font = `${fontSize}px system-ui, sans-serif`;
      const width = ctx.measureText(text).width;
      const top = y + radius + 4 / scale;
      const box = {
        left: x - width / 2 - 2 / scale,
        right: x + width / 2 + 2 / scale,
        top: top - 1 / scale,
        bottom: top + fontSize + 1 / scale,
      };
      const overlapped = labelBoxesRef.current.some(
        (item) =>
          box.left < item.right &&
          box.right > item.left &&
          box.top < item.bottom &&
          box.bottom > item.top,
      );
      if ((forced || !overlapped) && labelCountRef.current < 24) {
        labelBoxesRef.current.push(box);
        labelCountRef.current += 1;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillStyle = constellationRgba(
          CONSTELLATION_LABEL_COLOR,
          Math.max(0.45, fade * (dimmed ? 0.55 : 1)),
        );
        ctx.fillText(text, x, top);
      }
    }
    ctx.globalAlpha = 1;
  }, [
    depthById,
    getGlowSprite,
    glowIds,
    hoverNode,
    isEntities,
    labelIds,
    neighbors,
    quality,
    requestLayoutReset,
    selectedNodeId,
    staticMode,
  ]);

  const handleFramePre = useCallback(() => {
    labelBoxesRef.current = [];
    labelCountRef.current = 0;
  }, []);

  const paintPointerArea = useCallback(
    (node: FgNode, color: string, ctx: CanvasRenderingContext2D) => {
      if (
        (node.x !== undefined && !Number.isFinite(node.x))
        || (node.y !== undefined && !Number.isFinite(node.y))
      ) {
        return;
      }
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(node.x ?? 0, node.y ?? 0, node.r + 3, 0, Math.PI * 2);
      ctx.fill();
    },
    [],
  );

  const linkColor = useCallback((l: FgLink) => {
    const source = linkEndId(l.source);
    const target = linkEndId(l.target);
    if (activeConnectionId) {
      const touches = source === activeConnectionId || target === activeConnectionId;
      return touches
        ? CONSTELLATION_EDGE_HOVER_COLOR
        : `rgba(${CONSTELLATION_EDGE_RGB},${CONSTELLATION_EDGE_DIM_ALPHA})`;
    }
    const farEdge =
      depthById.get(source) === 'far' || depthById.get(target) === 'far';
    const hubDegree = Math.max(degreeOf(l.source), degreeOf(l.target));
    const capAlpha = (alpha: number): number =>
      Math.min(alpha, farEdge ? CONSTELLATION_FAR_EDGE_ALPHA : alpha);
    if (l.kind === 'entity' && l.family && CONSTELLATION_FAMILY_COLORS[l.family]) {
      const alpha = capAlpha(constellationHubEdgeAlpha(0.55, hubDegree));
      return CONSTELLATION_FAMILY_COLORS[l.family].replace(/,[\d.]+\)$/, `,${alpha.toFixed(2)})`);
    }
    if (l.kind === 'entity') {
      const alpha = capAlpha(constellationHubEdgeAlpha(0.45, hubDegree));
      return CONSTELLATION_FAMILY_FALLBACK_COLOR.replace(/,[\d.]+\)$/, `,${alpha.toFixed(2)})`);
    }
    return `rgba(${CONSTELLATION_EDGE_RGB},${capAlpha(CONSTELLATION_MEMORY_EDGE_ALPHA)})`;
  }, [activeConnectionId, depthById]);

  const linkWidth = useCallback((l: FgLink) => {
    const zoom = fgRef.current?.zoom() ?? 1;
    if (activeConnectionId) {
      const touches = linkEndId(l.source) === activeConnectionId
        || linkEndId(l.target) === activeConnectionId;
      if (touches) {
        return constellationEdgeWidth(CONSTELLATION_EDGE_HOVER_WIDTH, zoom);
      }
    }
    return constellationEdgeWidth(
      l.kind === 'entity'
        ? CONSTELLATION_ENTITY_EDGE_WIDTH
        : CONSTELLATION_MEMORY_EDGE_WIDTH,
      zoom,
    );
  }, [activeConnectionId]);

  const markUserInteraction = useCallback((): void => {
    userInteractedRef.current = true;
  }, []);

  const handleEngineStop = useCallback(() => {
    if (autoFittedRef.current || userInteractedRef.current) return;
    if (!displayData || displayData.nodes.length === 0) return;
    autoFittedRef.current = true;
    fgRef.current?.zoomToFit(staticMode ? 0 : 500, CONSTELLATION_FIT_PADDING);
  }, [displayData, staticMode]);

  const handleDragEnd = useCallback((node: FgNode) => {
    markUserInteraction();
    node.fx = undefined;
    node.fy = undefined;
  }, [markUserInteraction]);

  const handleHover = useCallback((node: FgNode | null) => {
    setHoverNode(node);
    if (node && !staticMode) fgRef.current?.resumeAnimation();
  }, [staticMode]);

  const arrowLength = useCallback((l: FgLink) => {
    const zoom = fgRef.current?.zoom() ?? 1;
    if (l.kind !== 'entity' || zoom < CONSTELLATION_ARROW_MIN_ZOOM) return 0;
    return CONSTELLATION_ARROW_LENGTH / zoom;
  }, []);

  const arrowRelPos = useCallback((l: FgLink) => {
    const s = endNode(l.source);
    const target = endNode(l.target);
    if (!s || !target) return 0.9;
    const sourceX = s.x ?? 0;
    const sourceY = s.y ?? 0;
    const targetX = target.x ?? 0;
    const targetY = target.y ?? 0;
    if (
      !Number.isFinite(sourceX)
      || !Number.isFinite(sourceY)
      || !Number.isFinite(targetX)
      || !Number.isFinite(targetY)
    ) {
      return 0.9;
    }
    const dist = Math.hypot(targetX - sourceX, targetY - sourceY);
    if (dist <= 0 || !Number.isFinite(dist)) return 0.9;
    return Math.min(0.95, Math.max(0.5, 1 - (target.r + 4) / dist));
  }, []);

  const particleCount = useCallback((l: FgLink) => {
    if (staticMode || !activeConnectionId) return 0;
    const touches = linkEndId(l.source) === activeConnectionId
      || linkEndId(l.target) === activeConnectionId;
    return touches ? 1 : 0;
  }, [activeConnectionId, staticMode]);

  const handleNodeClick = useCallback((node: FgNode) => {
    markUserInteraction();
    setSelectedNodeId(node.id);
    onNodeSelect?.(node as ConstellationNode);
    const fg = fgRef.current;
    if (!fg) return;
    const ms = staticMode ? 0 : 600;
    fg.centerAt(node.x ?? 0, node.y ?? 0, ms);
    fg.zoom(Math.max(fg.zoom(), CONSTELLATION_CLICK_ZOOM), ms);
  }, [markUserInteraction, onNodeSelect, staticMode]);

  const zoomBy = useCallback((factor: number) => {
    markUserInteraction();
    const fg = fgRef.current;
    if (!fg) return;
    fg.zoom(fg.zoom() * factor, staticMode ? 0 : 300);
  }, [markUserInteraction, staticMode]);

  const fitView = useCallback(() => {
    markUserInteraction();
    autoFittedRef.current = true;
    fgRef.current?.zoomToFit(staticMode ? 0 : 400, CONSTELLATION_FIT_PADDING);
  }, [markUserInteraction, staticMode]);

  useEffect(() => {
    if (!staticMode) return;
    const fg = fgRef.current;
    if (!fg) return;
    // 停帧档不能只调一次 pauseAnimation：它取消 rAF 后，任何一次重排（数据到达、
    // 容器尺寸变化、布局重置）都会清空画布且没人再重绘 → 星座图变空白「卡死」。
    // 这里恢复渲染一帧、下一帧再停：static 档始终留着一幅静止画面。
    fg.resumeAnimation();
    const frame = window.requestAnimationFrame(() => {
      fg.pauseAnimation();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [staticMode, displayFingerprint, size.w, size.h, layoutResetKey]);

  const tickParallax = useCallback((): void => {
    const target = parallaxTargetRef.current;
    const current = parallaxCurrentRef.current;
    current.x += (target.x - current.x) * 0.12;
    current.y += (target.y - current.y) * 0.12;
    if (parallaxRef.current) {
      parallaxRef.current.style.transform =
        `translate3d(${current.x.toFixed(2)}px, ${current.y.toFixed(2)}px, 0)`;
    }
    if (Math.abs(target.x - current.x) > 0.05 || Math.abs(target.y - current.y) > 0.05) {
      parallaxRafRef.current = requestAnimationFrame(tickParallax);
    } else {
      parallaxRafRef.current = 0;
    }
  }, []);

  const startParallax = useCallback((): void => {
    if (!parallaxRafRef.current) {
      parallaxRafRef.current = requestAnimationFrame(tickParallax);
    }
  }, [tickParallax]);

  const resetParallax = useCallback((): void => {
    if (parallaxRafRef.current) cancelAnimationFrame(parallaxRafRef.current);
    parallaxRafRef.current = 0;
    parallaxTargetRef.current = { x: 0, y: 0 };
    parallaxCurrentRef.current = { x: 0, y: 0 };
    if (parallaxRef.current) parallaxRef.current.style.transform = 'translate3d(0, 0, 0)';
  }, []);

  const handleParallaxMove = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>): void => {
      if (effectsOff) return;
      const rect = wrapperRef.current?.getBoundingClientRect();
      if (!rect || rect.width === 0 || rect.height === 0) return;
      parallaxTargetRef.current = {
        x: Math.max(-6, Math.min(6, ((event.clientX - rect.left) / rect.width - 0.5) * 12)),
        y: Math.max(-6, Math.min(6, ((event.clientY - rect.top) / rect.height - 0.5) * 12)),
      };
      startParallax();
    },
    [effectsOff, startParallax],
  );

  const handleParallaxLeave = useCallback((): void => {
    parallaxTargetRef.current = { x: 0, y: 0 };
    startParallax();
  }, [startParallax]);

  useEffect(() => {
    if (effectsOff) resetParallax();
    return () => {
      if (parallaxRafRef.current) cancelAnimationFrame(parallaxRafRef.current);
    };
  }, [effectsOff, resetParallax]);

  useEffect(() => {
    if (!ready || !forcesReady || size.w === 0) return;
    if (autoFittedRef.current || userInteractedRef.current) return;
    if (!displayData || displayData.nodes.length === 0) return;
    const timer = setTimeout(() => {
      if (autoFittedRef.current || userInteractedRef.current) return;
      autoFittedRef.current = true;
      fgRef.current?.zoomToFit(motionDisabled ? 0 : 400, CONSTELLATION_FIT_PADDING);
    }, 700);
    return () => clearTimeout(timer);
  }, [displayData, displayFingerprint, ready, forcesReady, size.w, motionDisabled]);

  const nodeTooltip = useCallback((node: FgNode): string => {
    if (node.kind === 'memory' && node.network !== undefined) {
      const networkLabel = t(`common:network.${CONSTELLATION_NETWORK_KEYS[node.network]}`);
      return `<div style="${TOOLTIP_BOX}">`
        + `<div style="color:#7e8ba6;font-family:monospace;">`
        + `${escapeHtml(networkLabel)}</div>`
        + `<div style="margin-top:4px;word-break:break-word;">`
        + `${escapeHtml(node.content ?? '')}</div></div>`;
    }
    const prefix = node.kind === 'skill' ? escapeHtml(t('tooltip.skillPrefix')) : '';
    const ref = node.refCount !== undefined
      ? `<div style="margin-top:4px;color:#7e8ba6;font-family:monospace;">`
        + `${escapeHtml(t('tooltip.refCount', { count: node.refCount }))}</div>`
      : '';
    return `<div style="${TOOLTIP_BOX}">`
      + `<div style="word-break:break-word;">${prefix}${escapeHtml(node.name)}</div>`
      + `${ref}</div>`;
  }, [t]);

  const linkTooltip = useCallback((l: FgLink): string => (
    l.relation
      ? `<div style="${TOOLTIP_BOX}">`
        + `${escapeHtml(t('tooltip.relation', { relation: l.relation }))}</div>`
      : ''
  ), [t]);

  return (
    <Card className="rounded-3xl">
      <CardContent className="flex flex-col gap-4 p-6">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-medium">
              {isEntities ? t('titleEntities') : t('titleMemories')}
            </h2>
            <p className="mt-1 font-mono text-xs text-muted-foreground">
              {isEntities
                ? t('captionEntities', {
                    limit: CONSTELLATION_EDGE_LIMIT,
                    perNode: CONSTELLATION_EDGE_PER_NODE_LIMIT,
                  })
                : t('caption')}
              {!isEntities && (
                <>
                  <br />
                  {t('captionExtra')}
                </>
              )}
            </p>
          </div>
          {data && (
            <div className="flex flex-col items-end gap-1">
              <p className="flex flex-wrap justify-end gap-x-3 gap-y-0.5 font-mono text-xs text-muted-foreground">
                <span className="whitespace-nowrap">
                  {t('counts.entities', { count: displayData?.counts.entities ?? data.counts.entities })}
                </span>
                <span className="whitespace-nowrap">
                  {t('counts.relations', { count: displayData?.counts.relations ?? data.counts.relations })}
                </span>
                {!isEntities && (
                  <span className="whitespace-nowrap">
                    {t('counts.memories', { count: data.counts.memories })}
                  </span>
                )}
              </p>
              {isEntities && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-auto px-1.5 text-xs"
                  aria-pressed={showAllEdges}
                  onClick={() => setShowAllEdges((value: boolean) => !value)}
                >
                  {showAllEdges
                    ? t('edges.showLimited', { count: CONSTELLATION_EDGE_LIMIT })
                    : t('edges.showAll', { count: data.links.length })}
                </Button>
              )}
            </div>
          )}
        </div>
        {isLoading ? (
          <Skeleton className="h-[min(560px,70vh)] w-full" />
        ) : errorMessage && !data ? (
          <div className="flex h-[min(560px,70vh)] flex-col items-center justify-center gap-3 px-4 text-center">
            <p className="text-sm text-muted-foreground">{errorMessage}</p>
            <Button variant="outline" size="sm" onClick={refetch}>
              {t('common:retry')}
            </Button>
          </div>
        ) : displayData && displayData.nodes.length === 0 ? (
          <div className="flex h-[min(560px,70vh)] items-center justify-center px-4 text-center text-sm text-muted-foreground">
            {isEntities ? t('emptyEntities') : t('emptyMemories')}
          </div>
        ) : data ? (
          <>
            <div
              ref={wrapperRef}
              className="relative w-full overflow-hidden"
              data-graph-quality={quality}
              style={{ height: 'min(560px, 70vh)' }}
              onPointerDown={markUserInteraction}
              onWheel={markUserInteraction}
              onPointerMove={handleParallaxMove}
              onPointerLeave={handleParallaxLeave}
            >
              {size.w > 0 && size.h > 0 && (
                <div ref={parallaxRef} className="absolute inset-0 will-change-transform">
                <ForceGraph2D
                  key={layoutResetKey}
                  ref={fgRef}
                  width={size.w}
                  height={size.h}
                  backgroundColor="transparent"
                  graphData={ready && forcesReady ? displayData : EMPTY_CONSTELLATION}
                  warmupTicks={staticMode
                    ? CONSTELLATION_STATIC_WARMUP_TICKS
                    : CONSTELLATION_WARMUP_TICKS}
                  cooldownTicks={staticMode ? 0 : CONSTELLATION_COOLDOWN_TICKS}
                  minZoom={0.15}
                  maxZoom={8}
                  nodeVisibility={nodeVisible}
                  linkVisibility={linkVisible}
                  nodeCanvasObjectMode={() => 'replace'}
                  nodeCanvasObject={paintNode}
                  nodePointerAreaPaint={paintPointerArea}
                  nodeLabel={nodeTooltip}
                  linkLabel={linkTooltip}
                  linkColor={linkColor}
                  linkWidth={linkWidth}
                  linkCurvature={CONSTELLATION_EDGE_CURVENESS}
                  onRenderFramePre={handleFramePre}
                  linkDirectionalArrowLength={arrowLength}
                  linkDirectionalArrowRelPos={arrowRelPos}
                  linkDirectionalArrowColor={linkColor}
                  linkDirectionalParticles={particleCount}
                  linkDirectionalParticleWidth={particleWidth}
                  linkDirectionalParticleSpeed={particleSpeed}
                  linkDirectionalParticleColor={particleColor}
                  onNodeClick={handleNodeClick}
                  onNodeHover={handleHover}
                  onNodeDragEnd={handleDragEnd}
                  onEngineStop={handleEngineStop}
                />
                </div>
              )}
              <div
                aria-hidden
                className="bd-vignette pointer-events-none absolute inset-0 z-[5]"
              />
              {!effectsOff && (
                <div
                  aria-hidden
                  className="bd-grain pointer-events-none absolute inset-0 z-[6]"
                />
              )}
              <div className="absolute right-2 top-2 z-10 flex flex-col gap-1">
                <Button
                  variant="outline"
                  size="icon"
                  className="h-7 w-7 bg-card/80"
                  aria-label={t('aria.zoomIn')}
                  onClick={() => zoomBy(CONSTELLATION_ZOOM_STEP)}
                >
                  <Plus />
                </Button>
                <Button
                  variant="outline"
                  size="icon"
                  className="h-7 w-7 bg-card/80"
                  aria-label={t('aria.zoomOut')}
                  onClick={() => zoomBy(1 / CONSTELLATION_ZOOM_STEP)}
                >
                  <Minus />
                </Button>
                <Button
                  variant="outline"
                  size="icon"
                  className="h-7 w-7 bg-card/80"
                  aria-label={t('aria.resetView')}
                  onClick={fitView}
                >
                  <Maximize />
                </Button>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              {CONSTELLATION_LEGEND.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  aria-pressed={!hiddenKeys.has(item.key)}
                  onClick={() => toggleLegend(item.key)}
                  className={`flex items-center gap-1.5 font-mono text-xs text-muted-foreground transition-opacity hover:text-foreground ${
                    hiddenKeys.has(item.key) ? 'opacity-40' : ''
                  }`}
                >
                  <span
                    className="inline-block h-2 w-2 rounded-full"
                    style={{ backgroundColor: item.color }}
                  />
                  {legendLabel(item.key)}
                </button>
              ))}
            </div>
          </>
        ) : null}
      </CardContent>
    </Card>
  );
};

export default memo(ConstellationGraph);
