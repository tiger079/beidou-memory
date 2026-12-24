import { useEffect, useRef } from 'react';

const TOTAL_DURATION = 2.7;
const LANE_COUNT = 6;
const LANE_OPACITIES = [0.92, 0.74, 0.58, 0.44, 0.34, 0.3];
const PARTICLES_PER_LANE = 4;
const MAX_STEP = 1 / 30;
const CATCH_UP_STEP = 1 / 60;
const PARTICLE_RAMP = 3.2;
const PARTICLE_DRAG = 0.45;
const PARTICLE_SIDEWAYS = 5;
const BURST_COUNT = 34;
const BURST_LIFE = 0.58;
const BURST_DRAG = 5.2;
const HIT_FLASH = 0.5;

interface Point {
  x: number;
  y: number;
}

interface LaneParticle {
  delay: number;
  size: number;
  fixedT: number;
  cruise: number;
  drift: number;
}

interface FlowParticle {
  laneIndex: number;
  delay: number;
  t: number;
  speed: number;
  cruise: number;
  size: number;
  drift: number;
  fixedT: number;
  delivered: boolean;
}

interface BurstParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  life: number;
  maxLife: number;
}

interface LaneGeometry {
  start: Point;
  controlA: Point;
  controlB: Point;
  end: Point;
  gray: boolean;
  opacity: number;
  particles: LaneParticle[];
}

interface StageNode {
  x: number;
  y: number;
  label: string;
}

interface SkyStar {
  x: number;
  y: number;
  size: number;
  alpha: number;
  warm: boolean;
}

interface FirstConnector {
  controlA: Point;
  controlB: Point;
}

interface FlowScene {
  width: number;
  height: number;
  compact: boolean;
  starX: number;
  starY: number;
  lanes: LaneGeometry[];
  nodes: StageNode[];
  sky: SkyStar[];
  firstConnector: FirstConnector | null;
}

interface Palette {
  accent: string;
  accentSoft: string;
  cool: string;
  coolSoft: string;
  fg: string;
  fgMuted: string;
  star: string;
  bg: string;
}

interface RecallFlowCanvasProps {
  className?: string;
  stageLabels?: readonly string[];
  grayFlags?: readonly boolean[];
}

const clamp01 = (value: number): number => Math.max(0, Math.min(1, value));
const lerp = (from: number, to: number, amount: number): number =>
  from + (to - from) * amount;
const easeOutCubic = (value: number): number => 1 - (1 - value) ** 3;
const easeOutQuint = (value: number): number => 1 - (1 - value) ** 5;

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

const resolvePalette = (canvas: HTMLCanvasElement): Palette => {
  const styles = window.getComputedStyle(canvas);
  const read = (token: string): string => styles.getPropertyValue(token).trim();
  return {
    accent: read('--bd-accent'),
    accentSoft: read('--bd-accent-soft'),
    cool: read('--bd-cool'),
    coolSoft: read('--bd-cool-soft'),
    fg: read('--bd-fg'),
    fgMuted: read('--bd-fg-muted'),
    star: read('--bd-star'),
    bg: read('--bd-bg'),
  };
};

const hasPalette = (palette: Palette): boolean =>
  palette.accent.length > 0 &&
  palette.accentSoft.length > 0 &&
  palette.cool.length > 0 &&
  palette.coolSoft.length > 0 &&
  palette.fg.length > 0 &&
  palette.fgMuted.length > 0 &&
  palette.star.length > 0 &&
  palette.bg.length > 0;

const makeGlowSprite = (
  color: string,
  radius: number,
  centerAlpha: number,
): HTMLCanvasElement => {
  const sprite = document.createElement('canvas');
  sprite.width = radius * 2;
  sprite.height = radius * 2;
  const context = sprite.getContext('2d');
  if (!context) return sprite;
  const gradient = context.createRadialGradient(
    radius,
    radius,
    0,
    radius,
    radius,
    radius,
  );
  gradient.addColorStop(0, rgba(color, centerAlpha));
  gradient.addColorStop(0.16, rgba(color, centerAlpha * 0.5));
  gradient.addColorStop(0.48, rgba(color, centerAlpha * 0.12));
  gradient.addColorStop(1, rgba(color, 0));
  context.fillStyle = gradient;
  context.fillRect(0, 0, sprite.width, sprite.height);
  return sprite;
};

const makeRaySprite = (color: string, size: number): HTMLCanvasElement => {
  const sprite = document.createElement('canvas');
  sprite.width = size;
  sprite.height = size;
  const context = sprite.getContext('2d');
  if (!context) return sprite;
  const center = size / 2;
  const length = size * 0.46;

  const glow = context.createRadialGradient(
    center,
    center,
    0,
    center,
    center,
    size * 0.34,
  );
  glow.addColorStop(0, rgba(color, 0.22));
  glow.addColorStop(0.4, rgba(color, 0.08));
  glow.addColorStop(1, rgba(color, 0));
  context.fillStyle = glow;
  context.fillRect(0, 0, size, size);

  context.globalCompositeOperation = 'lighter';
  context.lineWidth = 1.5;
  for (let index = 0; index < 4; index += 1) {
    const angle = (Math.PI / 2) * index;
    const tipX = center + Math.cos(angle) * length;
    const tipY = center + Math.sin(angle) * length;
    const lineGradient = context.createLinearGradient(
      center,
      center,
      tipX,
      tipY,
    );
    lineGradient.addColorStop(0, rgba(color, 0.85));
    lineGradient.addColorStop(0.35, rgba(color, 0.32));
    lineGradient.addColorStop(1, rgba(color, 0));
    context.strokeStyle = lineGradient;
    context.beginPath();
    context.moveTo(center + Math.cos(angle) * 6, center + Math.sin(angle) * 6);
    context.lineTo(tipX, tipY);
    context.stroke();
  }
  return sprite;
};

const cubicPoint = (
  p0: Point,
  p1: Point,
  p2: Point,
  p3: Point,
  t: number,
): Point => {
  const inverse = 1 - t;
  const a = inverse ** 3;
  const b = 3 * inverse ** 2 * t;
  const c = 3 * inverse * t ** 2;
  const d = t ** 3;
  return {
    x: a * p0.x + b * p1.x + c * p2.x + d * p3.x,
    y: a * p0.y + b * p1.y + c * p2.y + d * p3.y,
  };
};

const lanePoint = (lane: LaneGeometry, t: number): Point =>
  cubicPoint(lane.start, lane.controlA, lane.controlB, lane.end, t);

const laneFlowPoint = (
  lane: LaneGeometry,
  t: number,
  drift: number,
): Point => {
  const point = lanePoint(lane, t);
  const next = lanePoint(lane, Math.min(1, t + 0.01));
  const previous = lanePoint(lane, Math.max(0, t - 0.01));
  const tangentX = next.x - previous.x;
  const tangentY = next.y - previous.y;
  const length = Math.hypot(tangentX, tangentY) || 1;
  const offset = Math.sin(Math.PI * t) * drift;
  return {
    x: point.x - (tangentY / length) * offset,
    y: point.y + (tangentX / length) * offset,
  };
};

const strokeBezierProgress = (
  context: CanvasRenderingContext2D,
  start: Point,
  controlA: Point,
  controlB: Point,
  end: Point,
  progress: number,
): void => {
  if (progress <= 0) return;
  const steps = Math.max(2, Math.ceil(36 * progress));
  context.beginPath();
  for (let index = 0; index <= steps; index += 1) {
    const t = (progress * index) / steps;
    const point = cubicPoint(start, controlA, controlB, end, t);
    if (index === 0) {
      context.moveTo(point.x, point.y);
    } else {
      context.lineTo(point.x, point.y);
    }
  }
  context.stroke();
};

const buildScene = (
  width: number,
  height: number,
  stageLabels: readonly string[],
  grayFlags: readonly boolean[],
): FlowScene => {
  const random = seededRandom(0x0b1d0);
  const compact = width < 640;
  const starX = compact ? width * 0.56 : width * 0.4;
  const starY = compact ? height * 0.4 : height * 0.5;
  const laneTop = compact ? height * 0.08 : height * 0.12;
  const laneBottom = compact ? height * 0.74 : height * 0.88;

  const lanes: LaneGeometry[] = Array.from(
    { length: LANE_COUNT },
    (_: unknown, index: number): LaneGeometry => {
      const startY = lerp(laneTop, laneBottom, index / (LANE_COUNT - 1));
      const gray = grayFlags[index] ?? index === LANE_COUNT - 1;
      const particles: LaneParticle[] = Array.from(
        { length: PARTICLES_PER_LANE },
        (_particle: unknown, particleIndex: number): LaneParticle => ({
          delay: 0.18 + index * 0.055 + particleIndex * 0.1,
          size: 0.9 + random() * 0.85,
          fixedT: 0.22 + particleIndex * 0.19,
          cruise: 1.35 + random() * 0.45,
          drift: (random() - 0.5) * 2 * PARTICLE_SIDEWAYS,
        }),
      );
      return {
        start: { x: width * 0.035, y: startY },
        controlA: { x: width * 0.16, y: startY },
        controlB: { x: starX - width * 0.18, y: starY },
        end: { x: starX, y: starY },
        gray,
        opacity: LANE_OPACITIES[index] ?? 0.3,
        particles,
      };
    },
  );

  const nodeCount = Math.min(stageLabels.length, 3);
  const compactNodeX = [0.22, 0.5, 0.78];
  const desktopNodeX = [0.6, 0.76, 0.92];
  const nodes: StageNode[] = Array.from(
    { length: nodeCount },
    (_: unknown, index: number): StageNode => {
      const ratio = compact ? compactNodeX[index] : desktopNodeX[index];
      return {
        x: (ratio ?? 0.8) * width,
        y: compact ? height * 0.82 : starY,
        label: stageLabels[index] ?? '',
      };
    },
  );

  const firstConnector: FirstConnector | null =
    nodes.length > 0
      ? {
          controlA: {
            x: lerp(starX, nodes[0].x, 0.4),
            y: starY - height * (compact ? 0.02 : 0.07),
          },
          controlB: {
            x: lerp(starX, nodes[0].x, 0.6),
            y: nodes[0].y + height * (compact ? 0.04 : 0.07),
          },
        }
      : null;

  const skyCount = compact ? 52 : 96;
  const sky: SkyStar[] = Array.from(
    { length: skyCount },
    (_: unknown, index: number): SkyStar => ({
      x: random() * width,
      y: random() * height,
      size: 0.35 + random() * 0.65,
      alpha: 0.08 + random() * 0.2,
      warm: index % 13 === 0,
    }),
  );

  return {
    width,
    height,
    compact,
    starX,
    starY,
    lanes,
    nodes,
    sky,
    firstConnector,
  };
};

export default function RecallFlowCanvas({
  className,
  stageLabels = [],
  grayFlags = [],
}: RecallFlowCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext('2d');
    if (!context) return;

    const reduced = window.matchMedia(
      '(prefers-reduced-motion: reduce)',
    ).matches;
    const palette = resolvePalette(canvas);
    if (!hasPalette(palette)) return;
    const glowSprite = makeGlowSprite(palette.accentSoft, 128, 0.48);
    const coolGlowSprite = makeGlowSprite(palette.cool, 20, 0.5);
    const raySprite = makeRaySprite(palette.accentSoft, 160);

    let scene = buildScene(1, 1, stageLabels, grayFlags);
    let dpr = 1;
    let frameId = 0;
    let elapsed = 0;
    let lastNow = 0;
    let started = false;
    let finished = false;
    let hitTime = -1;
    let burst: BurstParticle[] = [];
    let flow: FlowParticle[] = [];

    const resetSimulation = (): void => {
      hitTime = -1;
      burst = [];
      flow = [];
      scene.lanes.forEach((lane: LaneGeometry, laneIndex: number) => {
        lane.particles.forEach((blueprint: LaneParticle) => {
          flow.push({
            laneIndex,
            delay: blueprint.delay,
            t: 0,
            speed: 0,
            cruise: blueprint.cruise,
            size: blueprint.size,
            drift: blueprint.drift,
            fixedT: blueprint.fixedT,
            delivered: false,
          });
        });
      });
    };

    const spawnBurst = (): void => {
      const random = seededRandom(0x7b1d);
      const scale = scene.compact ? 0.75 : 1;
      burst = Array.from(
        { length: BURST_COUNT },
        (_: unknown, index: number): BurstParticle => {
          const angle = (index / BURST_COUNT) * Math.PI * 2 + random() * 0.5;
          const speed = (70 + random() * 180) * scale;
          const maxLife = BURST_LIFE * (0.65 + random() * 0.35);
          return {
            x: scene.starX,
            y: scene.starY,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed,
            size: (1.2 + random() * 1.8) * scale,
            life: maxLife,
            maxLife,
          };
        },
      );
    };

    const stepSimulation = (dt: number, now: number): void => {
      flow.forEach((particle: FlowParticle) => {
        if (particle.delivered || now < particle.delay) return;
        const accel =
          (particle.cruise - particle.speed) * PARTICLE_RAMP -
          particle.speed * PARTICLE_DRAG;
        particle.speed += accel * dt;
        particle.t = Math.min(1, particle.t + particle.speed * dt);
        if (particle.t < 1) return;
        particle.delivered = true;
        if (hitTime < 0) {
          hitTime = now;
          spawnBurst();
        }
      });
      burst.forEach((particle: BurstParticle) => {
        const drag = Math.exp(-BURST_DRAG * dt);
        particle.vx *= drag;
        particle.vy *= drag;
        particle.x += particle.vx * dt;
        particle.y += particle.vy * dt;
        particle.life -= dt;
      });
      burst = burst.filter((particle: BurstParticle) => particle.life > 0);
    };

    const draw = (elapsed: number, isFinal: boolean): void => {
      const {
        width,
        height,
        compact,
        starX,
        starY,
        lanes,
        nodes,
        sky,
        firstConnector,
      } = scene;
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      context.clearRect(0, 0, width, height);

      const skyAlpha = easeOutCubic(clamp01(elapsed / 0.7));
      sky.forEach((star: SkyStar) => {
        context.globalAlpha = star.alpha * skyAlpha;
        context.fillStyle = star.warm ? palette.coolSoft : palette.fg;
        context.beginPath();
        context.arc(star.x, star.y, star.size, 0, Math.PI * 2);
        context.fill();
      });

      lanes.forEach((lane: LaneGeometry, index: number) => {
        const progress = easeOutCubic(
          clamp01((elapsed - index * 0.05) / 0.72),
        );
        if (progress <= 0) return;
        const laneColor = lane.gray ? palette.fgMuted : palette.cool;
        const baseAlpha = lane.gray ? 0.42 : lane.opacity;
        context.save();
        context.strokeStyle = laneColor;
        context.setLineDash(lane.gray ? [4, 5] : []);
        context.globalAlpha = baseAlpha * 0.16;
        context.lineWidth = 4;
        strokeBezierProgress(
          context,
          lane.start,
          lane.controlA,
          lane.controlB,
          lane.end,
          progress,
        );
        context.globalAlpha = baseAlpha;
        context.lineWidth = lane.gray ? 1 : 1.25;
        strokeBezierProgress(
          context,
          lane.start,
          lane.controlA,
          lane.controlB,
          lane.end,
          progress,
        );
        context.restore();

        context.globalAlpha = baseAlpha * progress;
        context.fillStyle = laneColor;
        context.beginPath();
        context.arc(lane.start.x, lane.start.y, 1.8, 0, Math.PI * 2);
        context.fill();
      });

      context.globalAlpha = 1;
      flow.forEach((particle: FlowParticle) => {
        const lane = lanes[particle.laneIndex];
        if (!lane) return;
        const laneColor = lane.gray ? palette.fgMuted : palette.coolSoft;
        if (isFinal || particle.delivered) {
          const point = lanePoint(lane, particle.fixedT);
          const glow = (compact ? 14 : 18) * particle.size;
          context.save();
          context.globalCompositeOperation = 'lighter';
          context.globalAlpha = lane.gray ? 0.4 : 0.62;
          context.drawImage(
            coolGlowSprite,
            point.x - glow / 2,
            point.y - glow / 2,
            glow,
            glow,
          );
          context.restore();
          context.globalAlpha = lane.gray ? 0.55 : 0.9;
          context.fillStyle = laneColor;
          context.beginPath();
          context.arc(point.x, point.y, 1.4 * particle.size, 0, Math.PI * 2);
          context.fill();
          return;
        }
        if (elapsed < particle.delay) return;
        const head = laneFlowPoint(lane, particle.t, particle.drift);
        const tail = laneFlowPoint(
          lane,
          Math.max(0, particle.t - 0.06),
          particle.drift,
        );
        const fade = Math.min(
          1,
          (elapsed - particle.delay) * 8 + 0.2,
          (1 - particle.t) * 6 + 0.2,
        );

        context.globalAlpha = fade * (lane.gray ? 0.35 : 0.55);
        context.strokeStyle = laneColor;
        context.lineWidth = 1.4 * particle.size;
        context.beginPath();
        context.moveTo(tail.x, tail.y);
        context.lineTo(head.x, head.y);
        context.stroke();

        const glow = (compact ? 16 : 22) * particle.size;
        context.save();
        context.globalCompositeOperation = 'lighter';
        context.globalAlpha = fade * (lane.gray ? 0.45 : 0.8);
        context.drawImage(
          coolGlowSprite,
          head.x - glow / 2,
          head.y - glow / 2,
          glow,
          glow,
        );
        context.restore();
        context.globalAlpha = fade;
        context.fillStyle = laneColor;
        context.beginPath();
        context.arc(head.x, head.y, 1.3 * particle.size, 0, Math.PI * 2);
        context.fill();
      });

      context.globalAlpha = 1;
      const starAppear = clamp01((elapsed - 0.8) / 0.55);
      if (starAppear > 0) {
        const grow = easeOutCubic(starAppear);
        const settle = easeOutQuint(clamp01((elapsed - 1.55) / 0.4));
        const scale = 0.68 + grow * 0.32 + settle * 0.04;
        const halo = (compact ? 68 : 108) * scale;
        context.save();
        context.globalCompositeOperation = 'lighter';
        context.globalAlpha = grow * 0.82;
        context.drawImage(
          glowSprite,
          starX - halo,
          starY - halo,
          halo * 2,
          halo * 2,
        );
        const raySize = (compact ? 108 : 156) * scale;
        context.globalAlpha = grow * 0.95;
        context.drawImage(
          raySprite,
          starX - raySize / 2,
          starY - raySize / 2,
          raySize,
          raySize,
        );
        context.restore();

        context.globalAlpha = grow;
        context.fillStyle = palette.accentSoft;
        context.beginPath();
        context.arc(
          starX,
          starY,
          (compact ? 2.6 : 3.4) * scale,
          0,
          Math.PI * 2,
        );
        context.fill();
        context.globalAlpha = grow * 0.9;
        context.fillStyle = palette.star;
        context.beginPath();
        context.arc(
          starX,
          starY,
          (compact ? 1.2 : 1.5) * scale,
          0,
          Math.PI * 2,
        );
        context.fill();
      }

      if (!isFinal && hitTime >= 0 && elapsed - hitTime <= HIT_FLASH) {
        const flashProgress = easeOutCubic(
          clamp01((elapsed - hitTime) / HIT_FLASH),
        );
        const inv = 1 - flashProgress;
        const flashGlow = (compact ? 110 : 170) * (0.6 + flashProgress * 0.8);
        context.save();
        context.globalCompositeOperation = 'lighter';
        context.globalAlpha = inv * inv * 0.9;
        context.drawImage(
          glowSprite,
          starX - flashGlow,
          starY - flashGlow,
          flashGlow * 2,
          flashGlow * 2,
        );
        context.restore();
        context.globalAlpha = inv * inv * 0.85;
        context.strokeStyle = palette.accent;
        context.lineWidth = 1.6;
        context.beginPath();
        context.arc(
          starX,
          starY,
          (compact ? 34 : 54) * (0.4 + flashProgress * 1.6),
          0,
          Math.PI * 2,
        );
        context.stroke();
      }

      if (!isFinal && burst.length > 0) {
        context.save();
        context.globalCompositeOperation = 'lighter';
        burst.forEach((particle: BurstParticle) => {
          const ratio = clamp01(particle.life / particle.maxLife);
          const fade = ratio * ratio;
          const glow = (compact ? 14 : 20) * particle.size * (0.5 + ratio);
          context.globalAlpha = fade * 0.85;
          context.drawImage(
            glowSprite,
            particle.x - glow / 2,
            particle.y - glow / 2,
            glow,
            glow,
          );
          context.globalAlpha = fade;
          context.fillStyle = palette.accentSoft;
          context.beginPath();
          context.arc(
            particle.x,
            particle.y,
            particle.size * (0.4 + ratio * 0.8),
            0,
            Math.PI * 2,
          );
          context.fill();
        });
        context.restore();
        context.globalAlpha = 1;
      }

      if (nodes.length > 0 && firstConnector) {
        const firstNode = nodes[0];
        const firstProgress = easeOutCubic(clamp01((elapsed - 1.76) / 0.42));
        if (firstProgress > 0) {
          context.save();
          context.strokeStyle = palette.cool;
          context.globalAlpha = 0.4;
          context.lineWidth = 1.1;
          strokeBezierProgress(
            context,
            { x: starX, y: starY },
            firstConnector.controlA,
            firstConnector.controlB,
            { x: firstNode.x, y: firstNode.y },
            firstProgress,
          );
          context.restore();
        }

        for (let index = 1; index < nodes.length; index += 1) {
          const previous = nodes[index - 1];
          const current = nodes[index];
          const progress = easeOutCubic(
            clamp01((elapsed - (1.88 + (index - 1) * 0.14)) / 0.32),
          );
          if (progress <= 0) continue;
          context.save();
          context.strokeStyle = palette.cool;
          context.globalAlpha = 0.4;
          context.lineWidth = 1.1;
          context.beginPath();
          context.moveTo(previous.x, previous.y);
          context.lineTo(
            lerp(previous.x, current.x, progress),
            lerp(previous.y, current.y, progress),
          );
          context.stroke();
          context.restore();
        }

        nodes.forEach((node: StageNode, index: number) => {
          const appear = easeOutCubic(
            clamp01((elapsed - (1.82 + index * 0.14)) / 0.36),
          );
          if (appear <= 0) return;
          const radius = (compact ? 5.5 : 7) * (0.7 + appear * 0.3);
          context.save();
          context.globalCompositeOperation = 'lighter';
          context.globalAlpha = appear * 0.35;
          const nodeGlow = radius * 6;
          context.drawImage(
            coolGlowSprite,
            node.x - nodeGlow / 2,
            node.y - nodeGlow / 2,
            nodeGlow,
            nodeGlow,
          );
          context.restore();

          context.globalAlpha = appear;
          context.fillStyle = palette.bg;
          context.beginPath();
          context.arc(node.x, node.y, radius, 0, Math.PI * 2);
          context.fill();
          context.globalAlpha = appear * 0.85;
          context.strokeStyle = palette.coolSoft;
          context.lineWidth = 1.1;
          context.beginPath();
          context.arc(node.x, node.y, radius, 0, Math.PI * 2);
          context.stroke();
          context.globalAlpha = appear;
          context.fillStyle = palette.cool;
          context.beginPath();
          context.arc(node.x, node.y, radius * 0.32, 0, Math.PI * 2);
          context.fill();

          if (node.label.length > 0) {
            context.font =
              '500 12px "PingFang SC", ui-sans-serif, system-ui, sans-serif';
            context.textAlign = 'center';
            context.textBaseline = 'top';
            context.fillStyle = palette.fgMuted;
            context.globalAlpha = appear * 0.9;
            context.fillText(node.label, node.x, node.y + radius + 8);
          }
        });
      }

      context.globalAlpha = 1;
    };

    const loop = (now: number): void => {
      if (lastNow === 0) lastNow = now;
      const dt = Math.min(Math.max((now - lastNow) / 1000, 0), MAX_STEP);
      lastNow = now;
      elapsed += dt;
      if (elapsed >= TOTAL_DURATION) {
        elapsed = TOTAL_DURATION;
        finished = true;
        frameId = 0;
        draw(TOTAL_DURATION, true);
        return;
      }
      stepSimulation(dt, elapsed);
      draw(elapsed, false);
      frameId = requestAnimationFrame(loop);
    };

    const start = (): void => {
      if (started) return;
      started = true;
      if (reduced) {
        finished = true;
        draw(TOTAL_DURATION, true);
        return;
      }
      elapsed = 0;
      lastNow = 0;
      resetSimulation();
      frameId = requestAnimationFrame(loop);
    };

    const resize = (): void => {
      const width = Math.max(1, canvas.clientWidth || window.innerWidth);
      const height = Math.max(1, canvas.clientHeight || window.innerHeight);
      const areaLimit = Math.sqrt(3_600_000 / (width * height));
      dpr = Math.max(
        0.75,
        Math.min(window.devicePixelRatio || 1, 1.5, areaLimit),
      );
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      scene = buildScene(width, height, stageLabels, grayFlags);
      resetSimulation();
      if (reduced || finished) {
        draw(TOTAL_DURATION, true);
        return;
      }
      if (elapsed > 0) {
        let simTime = 0;
        while (simTime < elapsed) {
          const step = Math.min(CATCH_UP_STEP, elapsed - simTime);
          simTime += step;
          stepSimulation(step, simTime);
        }
      }
      draw(elapsed, false);
    };

    resize();

    let observer: IntersectionObserver | null = null;
    if (reduced) {
      finished = true;
      draw(TOTAL_DURATION, true);
    } else if (typeof IntersectionObserver === 'undefined') {
      start();
    } else {
      observer = new IntersectionObserver(
        (entries: IntersectionObserverEntry[]) => {
          const visible = entries.some(
            (entry: IntersectionObserverEntry) => entry.isIntersecting,
          );
          if (!visible) return;
          start();
          observer?.disconnect();
          observer = null;
        },
        { threshold: 0.2 },
      );
      observer.observe(canvas);
    }

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => resize());
      resizeObserver.observe(canvas);
    }
    window.addEventListener('resize', resize, { passive: true });

    return () => {
      cancelAnimationFrame(frameId);
      observer?.disconnect();
      resizeObserver?.disconnect();
      window.removeEventListener('resize', resize);
    };
  }, [stageLabels, grayFlags]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={className ?? 'block h-full w-full'}
    />
  );
}
