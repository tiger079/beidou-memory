import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';

import usePrefersReducedMotion from '@/hooks/usePrefersReducedMotion';
import {
  starEdges,
  starNodes,
  type StarEdge,
  type StarNode,
} from '@/data/beidou';

const VIEW_WIDTH = 880;
const VIEW_HEIGHT = 560;
const FOV = 860;
const EDGE_GAP = 220;
const EDGE_DURATION = 620;
const NODE_DURATION = 520;
const CAMERA_SETTLE = 900;
const START_YAW = 0.52;
const START_PITCH = 0.3;
const BASE_YAW = -0.22;
const BASE_PITCH = 0.1;
const POINTER_YAW = 0.5;
const POINTER_PITCH = 0.28;
const LABEL_BREAKPOINT = 640;
const SPIN_SPEED = 0.2;
const DRAG_YAW_SENSITIVITY = 0.008;
const DRAG_PITCH_SENSITIVITY = 0.005;
const DRAG_FRICTION = 2.4;
const DRAG_DEAD_ZONE = 0.004;
const DRAG_PITCH_LIMIT = 0.55;
const DRAG_CLICK_THRESHOLD = 8;
const PUSH_IN_SCALE = 0.84;
const FOCUS_NEAR_SCALE = 1.45;
const FOCUS_FAR_SCALE = 0.66;

const CATEGORY_LABELS: Record<StarNode['category'], string> = {
  core: '核心系统',
  env: '动环与巡检设备',
  skill: '技能与反思',
};

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

interface Projected {
  x: number;
  y: number;
  depth: number;
  scale: number;
}

interface RevealNode {
  id: string;
  appear: number;
  level: number;
  position: Vec3;
}

interface RevealEdge {
  index: number;
  from: string;
  to: string;
  start: number;
  duration: number;
  bend: number;
  bulge: number;
}

interface RevealPlan {
  nodes: RevealNode[];
  nodeMap: Map<string, RevealNode>;
  edges: RevealEdge[];
  total: number;
}

interface SkyStar {
  position: Vec3;
  size: number;
  alpha: number;
  warm: boolean;
}

interface CameraState {
  elapsed: number;
  finished: boolean;
  started: boolean;
  visible: boolean;
  hidden: boolean;
  pointerYaw: number;
  pointerPitch: number;
  targetYaw: number;
  targetPitch: number;
  spinYaw: number;
  dragYaw: number;
  dragPitch: number;
  dragVelocity: number;
  dragging: boolean;
  dragLastX: number;
  dragLastY: number;
  dragTime: number;
  moved: number;
  frame: number;
  lastTime: number;
  width: number;
  height: number;
  dpr: number;
}

interface StarMapCanvasProps {
  activeId: string | null;
  activeIds: Set<string> | null;
  reduced: boolean;
  selectedId: string | null;
  onHover: (id: string | null) => void;
  onSelect: (id: string | null) => void;
}

const clamp01 = (value: number): number => Math.max(0, Math.min(1, value));
const clamp = (value: number, min: number, max: number): number =>
  Math.max(min, Math.min(max, value));
const lerp = (from: number, to: number, amount: number): number =>
  from + (to - from) * amount;
const depthToneOf = (scale: number): number =>
  clamp01(
    (scale - FOCUS_FAR_SCALE) / (FOCUS_NEAR_SCALE - FOCUS_FAR_SCALE),
  );
const easeOutCubic = (value: number): number => 1 - (1 - value) ** 3;
const easeInOutCubic = (value: number): number =>
  value < 0.5 ? 4 * value ** 3 : 1 - (-2 * value + 2) ** 3 / 2;
const easeOutBack = (value: number): number => {
  const overshoot = 1.2;
  const shifted = value - 1;
  return 1 + (overshoot + 1) * shifted ** 3 + overshoot * shifted ** 2;
};

const seededRandom = (seed: number): (() => number) => {
  let value = seed >>> 0;
  return (): number => {
    value = (value + 0x6d2b79f5) >>> 0;
    let next = Math.imul(value ^ (value >>> 15), 1 | value);
    next = (next + Math.imul(next ^ (next >>> 7), 61 | next)) ^ next;
    return ((next ^ (next >>> 14)) >>> 0) / 4_294_967_296;
  };
};

const rgba = (hex: string, alpha: number): string => {
  const value = hex.replace('#', '');
  const red = Number.parseInt(value.slice(0, 2), 16);
  const green = Number.parseInt(value.slice(2, 4), 16);
  const blue = Number.parseInt(value.slice(4, 6), 16);
  return `rgba(${red}, ${green}, ${blue}, ${alpha})`;
};

const HUB_NODE_ID: string = (() => {
  const degree = new Map<string, number>();
  starNodes.forEach((node: StarNode) => degree.set(node.id, 0));
  starEdges.forEach((edge: StarEdge) => {
    degree.set(edge.from, (degree.get(edge.from) ?? 0) + 1);
    degree.set(edge.to, (degree.get(edge.to) ?? 0) + 1);
  });
  let hubId = starNodes[0]?.id ?? '';
  let maxDegree = -1;
  degree.forEach((count: number, id: string) => {
    if (count > maxDegree) {
      maxDegree = count;
      hubId = id;
    }
  });
  return hubId;
})();

const buildPlan = (): RevealPlan => {
  const adjacency = new Map<string, { to: string; index: number }[]>();
  starNodes.forEach((node: StarNode) => adjacency.set(node.id, []));
  starEdges.forEach((edge: StarEdge, index: number) => {
    adjacency.get(edge.from)?.push({ to: edge.to, index });
    adjacency.get(edge.to)?.push({ to: edge.from, index });
  });

  const nodeMap = new Map<string, RevealNode>();
  const nodeLevel = new Map<string, number>([[HUB_NODE_ID, 0]]);
  const nodeAppear = new Map<string, number>([[HUB_NODE_ID, 0]]);
  const scheduled = new Set<number>();
  const edges: RevealEdge[] = [];
  const queue: string[] = [HUB_NODE_ID];

  while (queue.length > 0) {
    const source = queue.shift();
    if (!source) continue;
    const sourceAppear = nodeAppear.get(source) ?? 0;
    const sourceLevel = nodeLevel.get(source) ?? 0;
    const outgoing = adjacency.get(source) ?? [];

    outgoing.forEach((entry, orderIndex) => {
      if (scheduled.has(entry.index)) return;
      scheduled.add(entry.index);
      const start = sourceAppear + EDGE_GAP + orderIndex * 60;
      const targetAppear = start + EDGE_DURATION;
      edges.push({
        index: entry.index,
        from: source,
        to: entry.to,
        start,
        duration: EDGE_DURATION,
        bend: ((entry.index % 3) - 1) * 0.14 + 0.08,
        bulge: entry.index % 2 === 0 ? 28 : -28,
      });
      if (!nodeLevel.has(entry.to)) {
        nodeLevel.set(entry.to, sourceLevel + 1);
        nodeAppear.set(entry.to, targetAppear);
        queue.push(entry.to);
      }
    });
  }

  starEdges.forEach((edge: StarEdge, index: number) => {
    if (scheduled.has(index)) return;
    const fromAppear = nodeAppear.get(edge.from) ?? 0;
    const toAppear = nodeAppear.get(edge.to) ?? 0;
    const fromFirst = fromAppear <= toAppear;
    edges.push({
      index,
      from: fromFirst ? edge.from : edge.to,
      to: fromFirst ? edge.to : edge.from,
      start: Math.max(fromAppear, toAppear) + EDGE_GAP,
      duration: EDGE_DURATION,
      bend: ((index % 3) - 1) * 0.14 + 0.08,
      bulge: index % 2 === 0 ? 28 : -28,
    });
  });

  starNodes.forEach((node: StarNode, index: number) => {
    const level = nodeLevel.get(node.id) ?? 1;
    const z = level === 0 ? 0 : level * 72 + ((index % 3) - 1) * 26;
    nodeMap.set(node.id, {
      id: node.id,
      appear: nodeAppear.get(node.id) ?? 0,
      level,
      position: {
        x: (node.x - VIEW_WIDTH / 2) * 0.92,
        y: (node.y - VIEW_HEIGHT / 2) * 0.92,
        z,
      },
    });
  });

  const latest = Math.max(
    ...Array.from(nodeAppear.values()),
    0,
  );

  return {
    nodes: Array.from(nodeMap.values()),
    nodeMap,
    edges,
    total: latest + NODE_DURATION + CAMERA_SETTLE,
  };
};

const PLAN = buildPlan();

const buildSky = (): SkyStar[] => {
  const random = seededRandom(0x5a17);
  return Array.from({ length: 84 }, (_value: unknown, index: number) => ({
    position: {
      x: (random() - 0.5) * 1_240,
      y: (random() - 0.5) * 820,
      z: (random() - 0.5) * 620,
    },
    size: 0.4 + random() * 1.1,
    alpha: 0.1 + random() * 0.3,
    warm: index % 7 === 0,
  }));
};

const SKY = buildSky();

const project = (
  point: Vec3,
  yaw: number,
  pitch: number,
  centerX: number,
  centerY: number,
  sceneScale: number,
): Projected => {
  const cosYaw = Math.cos(yaw);
  const sinYaw = Math.sin(yaw);
  const cosPitch = Math.cos(pitch);
  const sinPitch = Math.sin(pitch);
  const rotatedX = point.x * cosYaw + point.z * sinYaw;
  const rotatedZ = -point.x * sinYaw + point.z * cosYaw;
  const rotatedY = point.y * cosPitch - rotatedZ * sinPitch;
  const depth = point.y * sinPitch + rotatedZ * cosPitch;
  const scale = FOV / (FOV + depth);
  return {
    x: centerX + rotatedX * scale * sceneScale,
    y: centerY + rotatedY * scale * sceneScale,
    depth,
    scale,
  };
};

const curvePoints = (
  from: Vec3,
  to: Vec3,
  bend: number,
  bulge: number,
  progress: number,
): Vec3[] => {
  const points: Vec3[] = [];
  const steps = Math.max(4, Math.ceil(22 * progress));
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy) || 1;
  const control: Vec3 = {
    x: (from.x + to.x) / 2 + (-dy / length) * length * bend,
    y: (from.y + to.y) / 2 + (dx / length) * length * bend,
    z: (from.z + to.z) / 2 + bulge,
  };
  for (let index = 0; index <= steps; index += 1) {
    const t = (progress * index) / steps;
    const inverse = 1 - t;
    points.push({
      x: inverse * inverse * from.x + 2 * inverse * t * control.x + t * t * to.x,
      y: inverse * inverse * from.y + 2 * inverse * t * control.y + t * t * to.y,
      z: inverse * inverse * from.z + 2 * inverse * t * control.z + t * t * to.z,
    });
  }
  return points;
};

const readPalette = (canvas: HTMLCanvasElement) => {
  const styles = window.getComputedStyle(canvas);
  const read = (token: string): string => styles.getPropertyValue(token).trim();
  return {
    accent: read('--bd-accent'),
    accentSoft: read('--bd-accent-soft'),
    cool: read('--bd-cool'),
    fg: read('--bd-fg'),
    fgMuted: read('--bd-fg-muted'),
    border: read('--bd-border'),
    bg: read('--bd-bg'),
  };
};

function StarMapCanvas({
  activeId,
  activeIds,
  reduced,
  selectedId,
  onHover,
  onSelect,
}: StarMapCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const buttonRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const positionsRef = useRef<Map<string, Projected>>(new Map());
  const drawRef = useRef<((elapsed: number) => void) | null>(null);
  const wakeRef = useRef<(() => void) | null>(null);
  const callbacksRef = useRef({ onHover, onSelect });
  const activeRef = useRef({ activeId, activeIds });
  const stateRef = useRef<CameraState>({
    elapsed: reduced ? PLAN.total : 0,
    finished: reduced,
    started: reduced,
    visible: false,
    hidden: false,
    pointerYaw: 0,
    pointerPitch: 0,
    targetYaw: 0,
    targetPitch: 0,
    spinYaw: 0,
    dragYaw: 0,
    dragPitch: 0,
    dragVelocity: 0,
    dragging: false,
    dragLastX: 0,
    dragLastY: 0,
    dragTime: 0,
    moved: 0,
    frame: 0,
    lastTime: 0,
    width: 1,
    height: 1,
    dpr: 1,
  });

  callbacksRef.current = { onHover, onSelect };
  activeRef.current = { activeId, activeIds };

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;
    const context = canvas.getContext('2d');
    if (!context) return;
    const palette = readPalette(canvas);
    if (!palette.accent || !palette.cool || !palette.fg || !palette.bg) return;

    const state = stateRef.current;
    state.pointerYaw = 0;
    state.pointerPitch = 0;
    state.targetYaw = 0;
    state.targetPitch = 0;
    state.spinYaw = 0;
    state.dragYaw = 0;
    state.dragPitch = 0;
    state.dragVelocity = 0;
    state.dragging = false;
    state.moved = 0;
    state.lastTime = 0;
    if (reduced) {
      state.elapsed = PLAN.total;
      state.finished = true;
      state.started = true;
    } else {
      state.elapsed = 0;
      state.finished = false;
      state.started = false;
    }

    const resize = (): void => {
      state.width = Math.max(1, canvas.clientWidth);
      state.height = Math.max(1, canvas.clientHeight);
      state.dpr = Math.min(window.devicePixelRatio || 1, 1.6);
      canvas.width = Math.round(state.width * state.dpr);
      canvas.height = Math.round(state.height * state.dpr);
      drawRef.current?.(state.elapsed);
    };

    const draw = (elapsed: number): void => {
      const { width, height, dpr } = state;
      const cameraProgress = reduced
        ? 1
        : easeOutCubic(clamp01(elapsed / PLAN.total));
      const zoom = lerp(PUSH_IN_SCALE, 1, cameraProgress);
      const sceneScale =
        Math.min(width / VIEW_WIDTH, height / VIEW_HEIGHT) * zoom;
      const centerX = width / 2;
      const centerY = height / 2;
      const baseYaw = lerp(START_YAW, BASE_YAW, cameraProgress);
      const basePitch = lerp(START_PITCH, BASE_PITCH, cameraProgress);
      const yaw = baseYaw + state.pointerYaw + state.spinYaw + state.dragYaw;
      const pitch = clamp(
        basePitch + state.pointerPitch + state.dragPitch,
        -1.15,
        1.15,
      );
      const active = activeRef.current;
      const positions = new Map<string, Projected>();

      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      context.clearRect(0, 0, width, height);

      SKY.forEach((star: SkyStar) => {
        const point = project(
          star.position,
          yaw,
          pitch,
          centerX,
          centerY,
          sceneScale,
        );
        const depthAlpha = clamp01(0.45 + point.scale * 0.7);
        context.globalAlpha = star.alpha * depthAlpha * clamp01(elapsed / 500);
        context.fillStyle = star.warm ? palette.accentSoft : palette.fg;
        context.beginPath();
        context.arc(point.x, point.y, star.size * point.scale, 0, Math.PI * 2);
        context.fill();
      });

      context.globalAlpha = 0.5;
      [180, 300, 420].forEach((radius: number, ringIndex: number) => {
        context.beginPath();
        for (let index = 0; index <= 56; index += 1) {
          const angle = (index / 56) * Math.PI * 2;
          const point = project(
            {
              x: Math.cos(angle) * radius,
              y: Math.sin(angle) * radius * 0.42,
              z: ringIndex * 46 - 46,
            },
            yaw,
            pitch,
            centerX,
            centerY,
            sceneScale,
          );
          if (index === 0) context.moveTo(point.x, point.y);
          else context.lineTo(point.x, point.y);
        }
        context.setLineDash([2, 9]);
        context.strokeStyle = palette.border;
        context.lineWidth = 1;
        context.stroke();
      });
      context.setLineDash([]);
      context.globalAlpha = 1;

      const projected = new Map<string, Projected>();
      PLAN.nodes.forEach((node: RevealNode) => {
        projected.set(
          node.id,
          project(node.position, yaw, pitch, centerX, centerY, sceneScale),
        );
      });

      const edgeOrder = [...PLAN.edges].sort(
        (first: RevealEdge, second: RevealEdge) => {
          const firstDepth =
            (projected.get(first.from)?.depth ?? 0) +
            (projected.get(first.to)?.depth ?? 0);
          const secondDepth =
            (projected.get(second.from)?.depth ?? 0) +
            (projected.get(second.to)?.depth ?? 0);
          return secondDepth - firstDepth;
        },
      );

      edgeOrder.forEach((edge: RevealEdge) => {
        const progress = easeInOutCubic(
          clamp01((elapsed - edge.start) / edge.duration),
        );
        if (progress <= 0) return;
        const from = PLAN.nodeMap.get(edge.from);
        const to = PLAN.nodeMap.get(edge.to);
        if (!from || !to) return;
        const points = curvePoints(
          from.position,
          to.position,
          edge.bend,
          edge.bulge,
          progress,
        );
        const projectedPoints = points.map((point: Vec3) =>
          project(point, yaw, pitch, centerX, centerY, sceneScale),
        );
        const isActive =
          active.activeId !== null &&
          (edge.from === active.activeId || edge.to === active.activeId);
        const isDimmed = active.activeId !== null && !isActive;
        const fromScale = projected.get(edge.from)?.scale ?? 1;
        const toScale = projected.get(edge.to)?.scale ?? 1;
        const depthAlpha = clamp01(
          0.22 + depthToneOf((fromScale + toScale) / 2) * 0.72,
        );
        context.globalAlpha =
          (0.2 + progress * 0.55) * depthAlpha * (isDimmed ? 0.3 : 1);
        context.strokeStyle = isActive ? palette.cool : palette.border;
        context.lineWidth = isActive ? 1.8 : 1;
        context.beginPath();
        projectedPoints.forEach((point: Projected, index: number) => {
          if (index === 0) context.moveTo(point.x, point.y);
          else context.lineTo(point.x, point.y);
        });
        context.stroke();

        if (progress < 1) {
          const head = projectedPoints[projectedPoints.length - 1];
          context.globalAlpha = 0.9;
          context.fillStyle = palette.accentSoft;
          context.beginPath();
          context.arc(head.x, head.y, 2.2 * head.scale, 0, Math.PI * 2);
          context.fill();
        }
      });

      const nodeOrder = [...PLAN.nodes].sort(
        (first: RevealNode, second: RevealNode) => {
          const firstDepth = projected.get(first.id)?.depth ?? 0;
          const secondDepth = projected.get(second.id)?.depth ?? 0;
          return secondDepth - firstDepth;
        },
      );

      nodeOrder.forEach((node: RevealNode) => {
        const source = starNodes.find((item: StarNode) => item.id === node.id);
        if (!source) return;
        const appear = clamp01((elapsed - node.appear) / NODE_DURATION);
        if (appear <= 0) return;
        const point = projected.get(node.id);
        if (!point) return;
        positions.set(node.id, point);
        const isHub = node.id === HUB_NODE_ID;
        const isDirect = active.activeId === node.id;
        const isVisible =
          active.activeIds === null || active.activeIds.has(node.id);
        const tone = depthToneOf(point.scale);
        const depthFade = lerp(0.42, 1, tone);
        const pop = easeOutBack(appear);
        const alpha = appear * (isVisible ? 1 : 0.2) * depthFade;
        const radius =
          source.radius *
          (0.35 + 0.65 * pop) *
          point.scale *
          lerp(0.86, 1.06, tone);
        const glowRadius = radius * (isHub ? 16 : 7);
        const color =
          source.category === 'core'
            ? palette.accent
            : source.category === 'env'
              ? palette.fg
              : palette.accentSoft;

        context.save();
        context.globalCompositeOperation = 'lighter';
        context.globalAlpha = alpha * (isHub ? 0.9 : 0.7);
        const glow = context.createRadialGradient(
          point.x,
          point.y,
          0,
          point.x,
          point.y,
          glowRadius,
        );
        glow.addColorStop(0, rgba(isHub ? palette.accentSoft : color, 0.5));
        glow.addColorStop(0.4, rgba(isHub ? palette.accent : color, 0.14));
        glow.addColorStop(1, rgba(color, 0));
        context.fillStyle = glow;
        context.beginPath();
        context.arc(point.x, point.y, glowRadius, 0, Math.PI * 2);
        context.fill();

        if (isHub) {
          const rayLength = 64 * point.scale * pop;
          context.globalAlpha = alpha * 0.75;
          context.strokeStyle = palette.accentSoft;
          context.lineWidth = 1.2;
          context.beginPath();
          context.moveTo(point.x - rayLength, point.y);
          context.lineTo(point.x + rayLength, point.y);
          context.moveTo(point.x, point.y - rayLength);
          context.lineTo(point.x, point.y + rayLength);
          context.stroke();
        }
        context.restore();

        const flash = 1 - clamp01((elapsed - node.appear) / 520);
        if (flash > 0) {
          context.globalAlpha = flash * 0.55;
          context.strokeStyle = palette.accentSoft;
          context.lineWidth = 1;
          context.beginPath();
          context.arc(
            point.x,
            point.y,
            radius * (1.6 + flash * 2.6),
            0,
            Math.PI * 2,
          );
          context.stroke();
        }

        if (source.category === 'skill') {
          context.globalAlpha = alpha * 0.45;
          context.strokeStyle = palette.accent;
          context.lineWidth = 1;
          context.setLineDash([2, 3]);
          context.beginPath();
          context.arc(
            point.x,
            point.y,
            radius + 3.5 * point.scale,
            0,
            Math.PI * 2,
          );
          context.stroke();
          context.setLineDash([]);
        }

        if (isDirect) {
          context.globalAlpha = 0.65 * depthFade;
          context.strokeStyle = palette.cool;
          context.lineWidth = 1.2;
          context.beginPath();
          context.arc(point.x, point.y, radius * 3.2, 0, Math.PI * 2);
          context.stroke();
          context.globalAlpha = 0.3 * depthFade;
          context.lineWidth = 1;
          context.beginPath();
          context.arc(point.x, point.y, radius * 4.6, 0, Math.PI * 2);
          context.stroke();
        }

        context.globalAlpha = alpha;
        context.fillStyle = color;
        context.beginPath();
        context.arc(point.x, point.y, radius, 0, Math.PI * 2);
        context.fill();
        context.fillStyle = palette.fg;
        context.beginPath();
        context.arc(point.x, point.y, radius * 0.36, 0, Math.PI * 2);
        context.fill();

        if (width >= LABEL_BREAKPOINT) {
          const labelAlpha =
            clamp01((elapsed - node.appear - 120) / 400) *
            (isVisible ? 1 : 0.35) *
            depthFade;
          context.globalAlpha = labelAlpha;
          context.font = `${Math.max(12, 12 * point.scale)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
          context.textBaseline = 'middle';
          context.lineWidth = 3;
          context.strokeStyle = palette.bg;
          context.strokeText(
            source.label,
            point.x + source.dx * point.scale * 0.9,
            point.y + source.dy * point.scale * 0.9,
          );
          context.fillStyle = isDirect ? palette.fg : palette.fgMuted;
          context.fillText(
            source.label,
            point.x + source.dx * point.scale * 0.9,
            point.y + source.dy * point.scale * 0.9,
          );
        }
      });

      context.globalAlpha = 1;
      positionsRef.current = positions;
      positions.forEach((point: Projected, id: string) => {
        const button = buttonRefs.current[id];
        if (!button) return;
        button.style.transform = `translate3d(${point.x - 18}px, ${point.y - 18}px, 0)`;
      });
    };

    drawRef.current = draw;
    resize();

    const stopLoop = (): void => {
      if (state.frame !== 0) {
        cancelAnimationFrame(state.frame);
        state.frame = 0;
      }
      state.lastTime = 0;
    };

    const updateSpin = (dt: number): void => {
      if (state.dragging) return;
      state.spinYaw += SPIN_SPEED * dt;
      if (Math.abs(state.dragVelocity) <= DRAG_DEAD_ZONE) {
        state.dragVelocity = 0;
        return;
      }
      state.dragYaw += state.dragVelocity * dt;
      state.dragVelocity *= Math.exp(-DRAG_FRICTION * dt);
    };

    const loop = (now: number): void => {
      state.frame = 0;
      if (state.hidden || !state.visible) return;
      const dt =
        state.lastTime === 0
          ? 1 / 60
          : Math.min(Math.max((now - state.lastTime) / 1000, 0), 1 / 30);
      state.lastTime = now;
      if (!state.finished) {
        state.elapsed = Math.min(PLAN.total, state.elapsed + dt * 1000);
        if (state.elapsed >= PLAN.total) state.finished = true;
      } else {
        updateSpin(dt);
      }
      const smooth = 1 - Math.exp(-dt * 10);
      state.pointerYaw += (state.targetYaw - state.pointerYaw) * smooth;
      state.pointerPitch += (state.targetPitch - state.pointerPitch) * smooth;
      draw(state.elapsed);
      state.frame = requestAnimationFrame(loop);
    };

    const wake = (): void => {
      if (reduced || state.frame !== 0) return;
      if (state.hidden || !state.visible || !state.started) return;
      state.lastTime = 0;
      state.frame = requestAnimationFrame(loop);
    };
    wakeRef.current = wake;

    const observer = new IntersectionObserver(
      (entries: IntersectionObserverEntry[]) => {
        const visible = entries.some(
          (entry: IntersectionObserverEntry) => entry.isIntersecting,
        );
        state.visible = visible;
        if (reduced) return;
        if (!visible) {
          stopLoop();
          return;
        }
        if (!state.started) {
          state.started = true;
          state.lastTime = 0;
        }
        wake();
      },
      { threshold: 0.2 },
    );

    if (!reduced) observer.observe(container);

    const handleVisibility = (): void => {
      state.hidden = document.hidden;
      if (state.hidden) {
        stopLoop();
        return;
      }
      wake();
    };
    document.addEventListener('visibilitychange', handleVisibility);

    const handleWindowPointerMove = (event: PointerEvent): void => {
      if (!state.dragging) return;
      const dx = event.clientX - state.dragLastX;
      const dy = event.clientY - state.dragLastY;
      const now = performance.now();
      const moveDt = Math.max((now - state.dragTime) / 1000, 1 / 240);
      state.dragLastX = event.clientX;
      state.dragLastY = event.clientY;
      state.dragTime = now;
      state.moved += Math.abs(dx) + Math.abs(dy);
      state.dragYaw += dx * DRAG_YAW_SENSITIVITY;
      state.dragPitch = clamp(
        state.dragPitch + dy * DRAG_PITCH_SENSITIVITY,
        -DRAG_PITCH_LIMIT,
        DRAG_PITCH_LIMIT,
      );
      const instant = (dx * DRAG_YAW_SENSITIVITY) / moveDt;
      state.dragVelocity = lerp(state.dragVelocity, instant, 0.45);
      wake();
    };

    const releaseDrag = (cancelled: boolean): void => {
      if (!state.dragging) return;
      state.dragging = false;
      if (cancelled) state.moved = DRAG_CLICK_THRESHOLD + 1;
      const limit = SPIN_SPEED * 8;
      state.dragVelocity = clamp(state.dragVelocity, -limit, limit);
      wake();
    };

    const handlePointerUp = (): void => releaseDrag(false);
    const handlePointerCancel = (): void => releaseDrag(true);

    window.addEventListener('pointermove', handleWindowPointerMove, {
      passive: true,
    });
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerCancel);
    window.addEventListener('resize', resize, { passive: true });

    return () => {
      observer.disconnect();
      stopLoop();
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pointermove', handleWindowPointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerCancel);
      window.removeEventListener('resize', resize);
      drawRef.current = null;
      wakeRef.current = null;
    };
  }, [reduced]);

  useEffect(() => {
    const state = stateRef.current;
    if (state.started) drawRef.current?.(state.elapsed);
  }, [activeId, activeIds, selectedId]);

  const hitTest = (clientX: number, clientY: number): string | null => {
    const container = containerRef.current;
    if (!container) return null;
    const rect = container.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    let closest: string | null = null;
    let closestDistance = Number.POSITIVE_INFINITY;
    positionsRef.current.forEach((point: Projected, id: string) => {
      const distance = Math.hypot(point.x - x, point.y - y);
      if (distance < 22 && distance < closestDistance) {
        closest = id;
        closestDistance = distance;
      }
    });
    return closest;
  };

  const handlePointerDown = (
    event: ReactPointerEvent<HTMLDivElement>,
  ): void => {
    if (reduced) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const state = stateRef.current;
    state.dragging = true;
    state.dragLastX = event.clientX;
    state.dragLastY = event.clientY;
    state.dragTime = performance.now();
    state.moved = 0;
    state.dragVelocity = 0;
    wakeRef.current?.();
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const container = containerRef.current;
    if (!container) return;
    const state = stateRef.current;
    const rect = container.getBoundingClientRect();
    if (!reduced && !state.dragging) {
      const normalizedX = (event.clientX - rect.left) / rect.width - 0.5;
      const normalizedY = (event.clientY - rect.top) / rect.height - 0.5;
      state.targetYaw = normalizedX * POINTER_YAW;
      state.targetPitch = normalizedY * POINTER_PITCH;
      wakeRef.current?.();
    }
    if (state.dragging) {
      callbacksRef.current.onHover(null);
      return;
    }
    const hit = hitTest(event.clientX, event.clientY);
    callbacksRef.current.onHover(hit);
  };

  const handlePointerLeave = (): void => {
    const state = stateRef.current;
    state.targetYaw = 0;
    state.targetPitch = 0;
    callbacksRef.current.onHover(null);
    if (!reduced) wakeRef.current?.();
  };

  const handleClick = (event: ReactMouseEvent<HTMLDivElement>): void => {
    const state = stateRef.current;
    if (state.moved > DRAG_CLICK_THRESHOLD) {
      state.moved = 0;
      return;
    }
    const hit = hitTest(event.clientX, event.clientY);
    callbacksRef.current.onSelect(hit);
  };

  const handleKeyDown = (
    event: ReactKeyboardEvent<HTMLButtonElement>,
    nodeId: string,
  ): void => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    callbacksRef.current.onSelect(nodeId);
  };

  return (
    <div
      ref={containerRef}
      role="group"
      aria-label="记忆星座图：11 个实体节点、10 条关系连线，悬停或聚焦节点可高亮一跳邻居，点击可固定选中"
      className={`relative aspect-[880/560] w-full select-none touch-pan-y lg:aspect-auto lg:h-full ${
        reduced ? '' : 'cursor-grab active:cursor-grabbing'
      }`}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      onClick={handleClick}
    >
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="block h-full w-full"
      />
      <div className="pointer-events-none absolute inset-0">
        {starNodes.map((node: StarNode) => (
          <button
            key={node.id}
            ref={(element: HTMLButtonElement | null) => {
              buttonRefs.current[node.id] = element;
            }}
            type="button"
            aria-label={`${node.label}，${CATEGORY_LABELS[node.category]}`}
            aria-pressed={selectedId === node.id}
            onPointerEnter={() => callbacksRef.current.onHover(node.id)}
            onPointerLeave={() => callbacksRef.current.onHover(null)}
            onFocus={() => callbacksRef.current.onHover(node.id)}
            onBlur={() => callbacksRef.current.onHover(null)}
            onClick={(event: ReactMouseEvent<HTMLButtonElement>) => {
              event.stopPropagation();
              if (stateRef.current.moved > DRAG_CLICK_THRESHOLD) {
                stateRef.current.moved = 0;
                return;
              }
              callbacksRef.current.onSelect(node.id);
            }}
            onKeyDown={(event: ReactKeyboardEvent<HTMLButtonElement>) =>
              handleKeyDown(event, node.id)
            }
            className="pointer-events-auto absolute left-0 top-0 size-9 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-bd-accent"
            style={{ transform: 'translate3d(-100px, -100px, 0)' }}
          />
        ))}
      </div>
    </div>
  );
}

export default function StarMap() {
  const reduce = usePrefersReducedMotion();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const activeId = hoveredId ?? selectedId;

  useEffect(() => {
    const handleEscape = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      setSelectedId(null);
      setHoveredId(null);
    };
    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, []);

  const neighborMap = useMemo(() => {
    const map = new Map<string, Set<string>>();
    starNodes.forEach((node: StarNode) => map.set(node.id, new Set<string>()));
    starEdges.forEach((edge: StarEdge) => {
      map.get(edge.from)?.add(edge.to);
      map.get(edge.to)?.add(edge.from);
    });
    return map;
  }, []);

  const activeIds = useMemo(() => {
    if (!activeId) return null;
    const ids = new Set<string>([activeId]);
    neighborMap.get(activeId)?.forEach((id: string) => ids.add(id));
    return ids;
  }, [activeId, neighborMap]);

  const activeNode = activeId
    ? starNodes.find((node: StarNode) => node.id === activeId)
    : undefined;

  const handleSelect = (nodeId: string | null): void => {
    if (nodeId === null) {
      setSelectedId(null);
      setHoveredId(null);
      return;
    }
    setSelectedId((current) => (current === nodeId ? null : nodeId));
    setHoveredId(null);
  };

  return (
    <div className="relative lg:h-full">
      <div className="relative lg:h-full">
        <StarMapCanvas
          activeId={activeId}
          activeIds={activeIds}
          reduced={reduce}
          selectedId={selectedId}
          onHover={setHoveredId}
          onSelect={handleSelect}
        />
      </div>

      <p
        className="mt-1 text-center text-xs text-bd-fg-muted md:hidden"
        aria-live="polite"
      >
        {activeNode ? activeNode.label : '点一个节点，看它的邻居'}
      </p>
      <p
        className="absolute inset-x-0 bottom-3 hidden rounded-full bg-bd-surface px-3 py-1 text-center text-xs text-bd-fg-muted md:block"
        aria-live="polite"
      >
        {activeNode
          ? `${activeNode.label} · ${neighborMap.get(activeNode.id)?.size ?? 0} 个一跳邻居`
          : '悬停高亮，点击固定选中'}
      </p>
    </div>
  );
}
