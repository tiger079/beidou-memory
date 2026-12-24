import { useEffect, useRef } from 'react';

const TOTAL_DURATION = 3_400;
const TRAVEL_START = 300;
const TRAVEL_DURATION = 1_250;
const FLOW_START = 240;
const FLOW_DURATION = 1_150;
const FLOW_STAGGER = 40;
const MERGE_TIME = 1_550;
const TRUNK_DURATION = 320;
const BURST_LIFE = 0.95;
const BREATH_START = 2_200;
const BREATH_END = 3_400;
const MAX_DT = 1 / 30;
const BURST_COUNT = 88;
const BURST_DRAG = 2.6;

interface ReflectMergeCanvasProps {
  before: number;
  after: number;
  className?: string;
}

interface Vec {
  x: number;
  y: number;
}

interface MergeTarget {
  x: number;
  y: number;
  radius: number;
  warm: boolean;
}

interface MergeParticle {
  startX: number;
  startY: number;
  controlX: number;
  controlY: number;
  endX: number;
  endY: number;
  targetIndex: number;
  delay: number;
  size: number;
  alpha: number;
  warm: boolean;
}

interface ArchiveZone {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface FlowLine {
  startX: number;
  startY: number;
  controlX: number;
  controlY: number;
  endX: number;
  endY: number;
  delay: number;
}

interface BurstParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
}

interface BurstState {
  particles: BurstParticle[];
  time: number;
}

interface MergeScene {
  width: number;
  height: number;
  archive: ArchiveZone;
  targets: MergeTarget[];
  particles: MergeParticle[];
  links: [number, number][];
  restoreFrom: Vec;
  restoreTo: Vec;
  flowLines: FlowLine[];
  trunk: FlowLine;
  junction: Vec;
  burst: BurstState;
}

interface Palette {
  star: string;
  fg: string;
  accentSoft: string;
  bg: string;
  border: string;
  muted: string;
}

const clamp01 = (value: number): number => Math.max(0, Math.min(1, value));
const easeOutCubic = (value: number): number => 1 - (1 - value) ** 3;
const easeInOutCubic = (value: number): number =>
  value < 0.5 ? 4 * value ** 3 : 1 - (-2 * value + 2) ** 3 / 2;

const seededRandom = (seed: number): (() => number) => {
  let value = seed >>> 0;
  return (): number => {
    value = (value + 0x6d2b79f5) >>> 0;
    let next = Math.imul(value ^ (value >>> 15), 1 | value);
    next = (next + Math.imul(next ^ (next >>> 7), 61 | next)) ^ next;
    return ((next ^ (next >>> 14)) >>> 0) / 4_294_967_296;
  };
};

const readToken = (name: string): string =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim();

const readPalette = (): Palette => ({
  star: readToken('--bd-star'),
  fg: readToken('--bd-fg'),
  accentSoft: readToken('--bd-accent-soft'),
  bg: readToken('--bd-bg'),
  border: readToken('--bd-border'),
  muted: readToken('--bd-fg-muted'),
});

const withAlpha = (color: string, alpha: number): string => {
  const trimmed = color.trim();
  if (trimmed.startsWith('#')) {
    const hex = trimmed.slice(1);
    const full =
      hex.length === 3
        ? hex
            .split('')
            .map((channel: string) => channel + channel)
            .join('')
        : hex;
    const red = Number.parseInt(full.slice(0, 2), 16);
    const green = Number.parseInt(full.slice(2, 4), 16);
    const blue = Number.parseInt(full.slice(4, 6), 16);
    return `rgba(${red}, ${green}, ${blue}, ${alpha})`;
  }
  const match = trimmed.match(/rgba?\(([^)]+)\)/);
  if (match) {
    const parts = match[1]
      .split(',')
      .map((part: string) => part.trim());
    return `rgba(${parts[0]}, ${parts[1]}, ${parts[2]}, ${alpha})`;
  }
  return trimmed;
};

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
  gradient.addColorStop(0, withAlpha(color, centerAlpha));
  gradient.addColorStop(0.18, withAlpha(color, centerAlpha * 0.48));
  gradient.addColorStop(0.5, withAlpha(color, centerAlpha * 0.12));
  gradient.addColorStop(1, withAlpha(color, 0));
  context.fillStyle = gradient;
  context.fillRect(0, 0, sprite.width, sprite.height);
  return sprite;
};

const makeRaySprite = (color: string): HTMLCanvasElement => {
  const size = 96;
  const center = size / 2;
  const sprite = document.createElement('canvas');
  sprite.width = size;
  sprite.height = size;
  const context = sprite.getContext('2d');
  if (!context) return sprite;

  const glow = context.createRadialGradient(
    center,
    center,
    0,
    center,
    center,
    center,
  );
  glow.addColorStop(0, withAlpha(color, 0.22));
  glow.addColorStop(0.24, withAlpha(color, 0.09));
  glow.addColorStop(0.62, withAlpha(color, 0.02));
  glow.addColorStop(1, withAlpha(color, 0));
  context.fillStyle = glow;
  context.fillRect(0, 0, size, size);

  context.globalCompositeOperation = 'lighter';
  context.strokeStyle = withAlpha(color, 0.56);
  context.lineWidth = 1;
  for (let index = 0; index < 4; index += 1) {
    const angle = (Math.PI / 2) * index;
    context.beginPath();
    context.moveTo(center + Math.cos(angle) * 5, center + Math.sin(angle) * 5);
    context.lineTo(
      center + Math.cos(angle) * center,
      center + Math.sin(angle) * center,
    );
    context.stroke();
  }
  return sprite;
};

const roundedRectPath = (
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void => {
  const r = Math.min(radius, width / 2, height / 2);
  context.beginPath();
  context.moveTo(x + r, y);
  context.lineTo(x + width - r, y);
  context.quadraticCurveTo(x + width, y, x + width, y + r);
  context.lineTo(x + width, y + height - r);
  context.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  context.lineTo(x + r, y + height);
  context.quadraticCurveTo(x, y + height, x, y + height - r);
  context.lineTo(x, y + r);
  context.quadraticCurveTo(x, y, x + r, y);
  context.closePath();
};

const quadraticPoint = (
  startX: number,
  startY: number,
  controlX: number,
  controlY: number,
  endX: number,
  endY: number,
  progress: number,
): Vec => {
  const inverse = 1 - progress;
  return {
    x:
      inverse * inverse * startX +
      2 * inverse * progress * controlX +
      progress * progress * endX,
    y:
      inverse * inverse * startY +
      2 * inverse * progress * controlY +
      progress * progress * endY,
  };
};

const stepBurst = (burst: BurstState, dt: number): void => {
  const clamped = Math.min(dt, MAX_DT);
  burst.particles.forEach((particle: BurstParticle) => {
    particle.vx += -particle.vx * BURST_DRAG * clamped;
    particle.vy += -particle.vy * BURST_DRAG * clamped;
    particle.x += particle.vx * clamped;
    particle.y += particle.vy * clamped;
    particle.life -= clamped;
  });
  burst.time += clamped;
};

const drawPartialQuadratic = (
  context: CanvasRenderingContext2D,
  line: FlowLine,
  progress: number,
): void => {
  const segments = 28;
  const steps = Math.max(1, Math.ceil(segments * progress));
  context.beginPath();
  context.moveTo(line.startX, line.startY);
  for (let index = 1; index <= steps; index += 1) {
    const t = Math.min(progress, index / segments);
    const point = quadraticPoint(
      line.startX,
      line.startY,
      line.controlX,
      line.controlY,
      line.endX,
      line.endY,
      t,
    );
    context.lineTo(point.x, point.y);
  }
  context.stroke();
};

const buildScene = (
  width: number,
  height: number,
  before: number,
  after: number,
): MergeScene => {
  const random = seededRandom((0x0b1d0 + before * 131 + after * 17) >>> 0);
  const pad = Math.max(10, Math.min(width * 0.04, 18));
  const archiveTop = height * 0.72;
  const archive: ArchiveZone = {
    x: pad,
    y: archiveTop,
    width: Math.max(1, width - pad * 2),
    height: Math.max(1, height - pad - archiveTop),
  };

  const fieldTop = pad + 8;
  const fieldBottom = archiveTop - 10;
  const fieldHeight = Math.max(1, fieldBottom - fieldTop);
  const fieldCenterY = (fieldTop + fieldBottom) / 2;

  const leftX0 = pad + 4;
  const leftX1 = width * 0.37;
  const rightX0 = width * 0.63;
  const rightX1 = width - pad - 8;
  const rightWidth = Math.max(1, rightX1 - rightX0);
  const rightCenterX = (rightX0 + rightX1) / 2;

  const targetCount = Math.max(1, after);
  const targetCols = targetCount <= 4 ? 2 : 7;
  const targetRows = Math.max(1, Math.ceil(targetCount / targetCols));
  const spacingX =
    targetCount <= 4
      ? Math.min(rightWidth * 0.42, 64)
      : (rightWidth * 0.84) / targetCols;
  const spacingY =
    targetCount <= 4
      ? Math.min(fieldHeight * 0.32, 52)
      : Math.min(fieldHeight * 0.7, 92) / targetRows;
  const targetRadius =
    targetCount <= 4
      ? Math.max(3.6, Math.min(width * 0.018, 6.2))
      : Math.max(1.7, Math.min(width * 0.008, 2.6));

  const targets: MergeTarget[] = Array.from(
    { length: targetCount },
    (_unused: unknown, index: number) => {
      const column = index % targetCols;
      const row = Math.floor(index / targetCols);
      return {
        x: rightCenterX + (column - (targetCols - 1) / 2) * spacingX,
        y: fieldCenterY + (row - (targetRows - 1) / 2) * spacingY,
        radius: targetRadius,
        warm: targetCount <= 4 ? true : index % 7 === 0,
      };
    },
  );

  const archiveCount = Math.max(0, before - targetCount);
  const archiveCols = archiveCount > 40 ? 14 : 16;
  const archiveRows = Math.max(
    1,
    Math.ceil(archiveCount / Math.max(1, archiveCols)),
  );
  const archiveInnerX = archive.x + 12;
  const archiveInnerWidth = Math.max(1, archive.width - 24);
  const archiveInnerY = archive.y + 6;
  const archiveInnerHeight = Math.max(1, archive.height - 12);
  const archiveCellWidth = archiveInnerWidth / Math.max(1, archiveCols);
  const archiveCellHeight = archiveInnerHeight / archiveRows;

  const sourceCols = 10;
  const sourceRows = Math.max(1, Math.ceil(before / sourceCols));
  const sourceCellWidth = Math.max(1, (leftX1 - leftX0) / sourceCols);
  const sourceCellHeight = Math.max(1, fieldHeight / sourceRows);

  const particles: MergeParticle[] = Array.from(
    { length: before },
    (_unused: unknown, index: number) => {
      const column = index % sourceCols;
      const row = Math.floor(index / sourceCols);
      const jitterX = (random() - 0.5) * sourceCellWidth * 0.55;
      const jitterY = (random() - 0.5) * sourceCellHeight * 0.55;
      const startX = leftX0 + (column + 0.5) * sourceCellWidth + jitterX;
      const startY = fieldTop + (row + 0.5) * sourceCellHeight + jitterY;

      const goesToTarget = index < targetCount;
      const targetIndex = goesToTarget ? index : -1;
      let endX = 0;
      let endY = 0;
      if (goesToTarget) {
        const target = targets[targetIndex];
        endX = target.x;
        endY = target.y;
      } else {
        const archiveIndex = index - targetCount;
        const archiveColumn = archiveIndex % archiveCols;
        const archiveRow = Math.floor(archiveIndex / archiveCols);
        endX = archiveInnerX + (archiveColumn + 0.5) * archiveCellWidth;
        endY = archiveInnerY + (archiveRow + 0.5) * archiveCellHeight;
      }

      const middleX = (startX + endX) / 2;
      const bend = (random() - 0.5) * (goesToTarget ? 54 : 26);
      const middleY = (startY + endY) / 2 + bend;

      return {
        startX,
        startY,
        controlX: middleX,
        controlY: middleY,
        endX,
        endY,
        targetIndex,
        delay: column * 34 + row * 28,
        size: 0.85 + random() * 0.85,
        alpha: 0.34 + random() * 0.42,
        warm: index % 11 === 0,
      };
    },
  );

  const links: [number, number][] = [];
  targets.forEach((_target: MergeTarget, index: number) => {
    const column = index % targetCols;
    if (column < targetCols - 1 && index + 1 < targetCount) {
      links.push([index, index + 1]);
    }
    if (index + targetCols < targetCount) {
      links.push([index, index + targetCols]);
    }
  });

  const restoreToTarget =
    targets.length > 0 ? targets[Math.floor(targets.length / 2)] : null;

  const junction: Vec = {
    x: width * 0.5,
    y: fieldCenterY,
  };

  const flowLineCount: number = 5;
  const flowLines: FlowLine[] = Array.from(
    { length: flowLineCount },
    (_unused: unknown, index: number) => {
      const ratio = flowLineCount === 1 ? 0.5 : index / (flowLineCount - 1);
      const startY = fieldTop + 6 + ratio * Math.max(1, fieldHeight - 12);
      const startX = leftX0 + random() * 10;
      return {
        startX,
        startY,
        controlX: startX + (junction.x - startX) * 0.62,
        controlY: startY,
        endX: junction.x,
        endY: junction.y,
        delay: index * FLOW_STAGGER,
      };
    },
  );

  const trunk: FlowLine = {
    startX: junction.x,
    startY: junction.y,
    controlX: (junction.x + rightCenterX) / 2,
    controlY: fieldCenterY - Math.min(18, fieldHeight * 0.06),
    endX: rightCenterX,
    endY: fieldCenterY,
    delay: 0,
  };

  const burstParticles: BurstParticle[] = Array.from(
    { length: BURST_COUNT },
    (_unused: unknown) => {
      const angle = random() * Math.PI * 2;
      const speed = 70 + random() * 210;
      const maxLife = 0.34 + random() * 0.56;
      return {
        x: junction.x,
        y: junction.y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: maxLife,
        maxLife,
        size: 0.8 + random() * 1.5,
      };
    },
  );

  return {
    width,
    height,
    archive,
    targets,
    particles,
    links,
    restoreFrom: {
      x: archive.x + archive.width / 2,
      y: archive.y,
    },
    restoreTo: {
      x: rightCenterX,
      y: restoreToTarget ? restoreToTarget.y : fieldCenterY,
    },
    flowLines,
    trunk,
    junction,
    burst: { particles: burstParticles, time: 0 },
  };
};

export default function ReflectMergeCanvas({
  before,
  after,
  className,
}: ReflectMergeCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext('2d');
    if (!context) return;

    const palette = readPalette();
    if (!palette.accentSoft || !palette.fg || !palette.bg) return;
    const amberGlow = makeGlowSprite(palette.accentSoft, 64, 0.5);
    const starGlow = makeGlowSprite(palette.star, 64, 0.42);
    const raySprite = makeRaySprite(palette.accentSoft);

    const reduced =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let dpr = 1;
    let scene = buildScene(1, 1, before, after);
    let frame = 0;
    let startedAt = 0;
    let started = false;
    let finished = false;

    const draw = (elapsed: number): void => {
      const {
        width,
        height,
        archive,
        targets,
        particles,
        links,
        restoreFrom,
        restoreTo,
        flowLines,
        trunk,
        junction,
        burst,
      } = scene;

      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      context.clearRect(0, 0, width, height);

      const bandProgress = easeOutCubic(clamp01(elapsed / 420));
      context.save();
      context.globalAlpha = 0.92 * bandProgress;
      context.fillStyle = withAlpha(palette.bg, 0.86);
      roundedRectPath(
        context,
        archive.x,
        archive.y,
        archive.width,
        archive.height,
        10,
      );
      context.fill();
      context.globalAlpha = bandProgress;
      context.setLineDash([4, 4]);
      context.strokeStyle = palette.border;
      context.lineWidth = 1;
      context.stroke();
      context.restore();

      const appear = easeOutCubic(clamp01(elapsed / 400));

      particles.forEach((particle: MergeParticle) => {
        context.globalAlpha = 0.22 * appear;
        context.fillStyle = particle.warm ? palette.accentSoft : palette.star;
        context.beginPath();
        context.arc(
          particle.startX,
          particle.startY,
          Math.max(0.6, particle.size * 0.68),
          0,
          Math.PI * 2,
        );
        context.fill();
      });

      flowLines.forEach((line: FlowLine) => {
        const progress = easeInOutCubic(
          clamp01((elapsed - (FLOW_START + line.delay)) / FLOW_DURATION),
        );
        if (progress <= 0) return;
        context.save();
        context.globalCompositeOperation = 'lighter';
        context.globalAlpha = 0.34 * (0.4 + 0.6 * progress);
        context.strokeStyle = palette.accentSoft;
        context.lineWidth = 1.1;
        drawPartialQuadratic(context, line, progress);
        context.restore();
      });

      const trunkProgress = easeOutCubic(
        clamp01((elapsed - MERGE_TIME) / TRUNK_DURATION),
      );
      if (trunkProgress > 0) {
        context.save();
        context.globalCompositeOperation = 'lighter';
        context.globalAlpha = 0.5 * trunkProgress;
        context.strokeStyle = palette.accentSoft;
        context.lineWidth = 1.8;
        drawPartialQuadratic(context, trunk, trunkProgress);
        context.restore();
      }

      links.forEach(([fromIndex, toIndex]: [number, number]) => {
        const from = targets[fromIndex];
        const to = targets[toIndex];
        if (!from || !to) return;
        const fromArrival = easeOutCubic(
          clamp01((elapsed - 1_180 - fromIndex * 8) / 620),
        );
        const toArrival = easeOutCubic(
          clamp01((elapsed - 1_180 - toIndex * 8) / 620),
        );
        const progress = Math.min(fromArrival, toArrival);
        if (progress <= 0) return;
        context.globalAlpha = 0.16 * progress;
        context.strokeStyle = palette.fg;
        context.lineWidth = 1;
        context.beginPath();
        context.moveTo(from.x, from.y);
        context.lineTo(to.x, to.y);
        context.stroke();
      });

      const restoreProgress = easeInOutCubic(clamp01((elapsed - 1_500) / 500));
      if (restoreProgress > 0) {
        const endX =
          restoreFrom.x + (restoreTo.x - restoreFrom.x) * restoreProgress;
        const endY =
          restoreFrom.y + (restoreTo.y - restoreFrom.y) * restoreProgress;
        context.save();
        context.globalAlpha = 0.18 * restoreProgress;
        context.setLineDash([3, 6]);
        context.strokeStyle = palette.muted;
        context.lineWidth = 1;
        context.beginPath();
        context.moveTo(restoreFrom.x, restoreFrom.y);
        context.quadraticCurveTo(
          (restoreFrom.x + restoreTo.x) / 2,
          Math.min(restoreFrom.y, restoreTo.y) - 18,
          endX,
          endY,
        );
        context.stroke();
        context.restore();
      }

      particles.forEach((particle: MergeParticle) => {
        const travel = easeInOutCubic(
          clamp01(
            (elapsed - (TRAVEL_START + particle.delay)) / TRAVEL_DURATION,
          ),
        );
        const position = quadraticPoint(
          particle.startX,
          particle.startY,
          particle.controlX,
          particle.controlY,
          particle.endX,
          particle.endY,
          travel,
        );

        if (travel > 0.02) {
          const tail = quadraticPoint(
            particle.startX,
            particle.startY,
            particle.controlX,
            particle.controlY,
            particle.endX,
            particle.endY,
            Math.max(0, travel - 0.14),
          );
          context.globalAlpha =
            0.26 * Math.sin(Math.PI * clamp01(travel)) * appear;
          context.strokeStyle = particle.warm
            ? palette.accentSoft
            : palette.star;
          context.lineWidth = 0.9;
          context.beginPath();
          context.moveTo(tail.x, tail.y);
          context.lineTo(position.x, position.y);
          context.stroke();
        }

        let alpha = particle.alpha * appear;
        let size = particle.size;
        if (particle.targetIndex >= 0) {
          const join = easeOutCubic(clamp01((travel - 0.72) / 0.28));
          alpha *= 1 - join * 0.82;
        } else {
          alpha *= 0.58;
          size *= 0.78;
        }
        if (alpha <= 0) return;
        context.globalAlpha = alpha;
        context.fillStyle = particle.warm ? palette.accentSoft : palette.star;
        context.beginPath();
        context.arc(position.x, position.y, size, 0, Math.PI * 2);
        context.fill();
      });

      const burstSeconds =
        clamp01((elapsed - MERGE_TIME) / (BURST_LIFE * 1000)) * BURST_LIFE;
      while (burst.time < burstSeconds) {
        stepBurst(burst, burstSeconds - burst.time);
      }

      if (burstSeconds > 0) {
        context.save();
        context.globalCompositeOperation = 'lighter';
        burst.particles.forEach((particle: BurstParticle) => {
          if (particle.life <= 0) return;
          const lifeRatio = clamp01(particle.life / particle.maxLife);
          const glowSize = particle.size * (10 + (1 - lifeRatio) * 8);
          context.globalAlpha = lifeRatio * lifeRatio * 0.9;
          context.drawImage(
            amberGlow,
            particle.x - glowSize / 2,
            particle.y - glowSize / 2,
            glowSize,
            glowSize,
          );
        });
        context.restore();
      }

      const mergeFlash = easeOutCubic(
        clamp01((elapsed - MERGE_TIME) / 420),
      );
      const breathPhase = clamp01(
        (elapsed - BREATH_START) / (BREATH_END - BREATH_START),
      );
      const breath =
        breathPhase > 0 && breathPhase < 1
          ? Math.sin(Math.PI * breathPhase)
          : 0;
      if (mergeFlash > 0) {
        const flashFade =
          1 - easeOutCubic(clamp01((elapsed - MERGE_TIME - 160) / 520));
        const junctionSize =
          Math.max(width, height) * (0.18 + mergeFlash * 0.16) + breath * 14;
        context.save();
        context.globalCompositeOperation = 'lighter';
        context.globalAlpha =
          mergeFlash * 0.34 * Math.max(0, flashFade) + 0.16 + breath * 0.12;
        context.drawImage(
          amberGlow,
          junction.x - junctionSize / 2,
          junction.y - junctionSize / 2,
          junctionSize,
          junctionSize,
        );
        context.restore();
      }

      targets.forEach((target: MergeTarget, index: number) => {
        const targetAppear = easeOutCubic(
          clamp01((elapsed - 140 - index * 14) / 480),
        );
        const arrival = easeOutCubic(
          clamp01((elapsed - 1_180 - index * 8) / 620),
        );
        if (targetAppear <= 0) return;

        const scale = 0.72 + targetAppear * 0.18 + arrival * 0.3;
        const glow = target.warm ? amberGlow : starGlow;
        const glowSize = target.radius * (target.warm ? 12 : 9) * scale;

        context.save();
        context.globalCompositeOperation = 'lighter';
        context.globalAlpha =
          (targetAppear * 0.34 + arrival * 0.46) * (target.warm ? 0.95 : 0.6);
        context.drawImage(
          glow,
          target.x - glowSize / 2,
          target.y - glowSize / 2,
          glowSize,
          glowSize,
        );
        if (after <= 4) {
          const raySize = target.radius * 8.5 * scale;
          context.globalAlpha = targetAppear * 0.4 + arrival * 0.5;
          context.drawImage(
            raySprite,
            target.x - raySize / 2,
            target.y - raySize / 2,
            raySize,
            raySize,
          );
        }
        context.restore();

        context.globalAlpha = targetAppear * 0.55 + arrival * 0.45;
        context.fillStyle = target.warm ? palette.accentSoft : palette.star;
        context.beginPath();
        context.arc(target.x, target.y, target.radius * scale, 0, Math.PI * 2);
        context.fill();
      });

      context.globalAlpha = 1;
    };

    const resize = (): void => {
      const width = Math.max(1, canvas.clientWidth || 1);
      const height = Math.max(1, canvas.clientHeight || 1);
      dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
      scene = buildScene(width, height, before, after);
      if (finished || reduced) {
        draw(TOTAL_DURATION);
      } else if (started && startedAt > 0) {
        draw(performance.now() - startedAt);
      } else {
        draw(0);
      }
    };

    let running = false;
    let pausedAt = 0;
    const supportsObserver = typeof IntersectionObserver !== 'undefined';
    let observer: IntersectionObserver | null = null;

    const loop = (now: number): void => {
      if (!running) return;
      if (startedAt === 0) startedAt = now;
      const elapsed = now - startedAt;
      if (elapsed >= TOTAL_DURATION) {
        draw(TOTAL_DURATION);
        finished = true;
        running = false;
        frame = 0;
        observer?.disconnect();
        return;
      }
      draw(elapsed);
      frame = requestAnimationFrame(loop);
    };

    if (supportsObserver) {
      observer = new IntersectionObserver(
        (entries: IntersectionObserverEntry[]) => {
          const visible = entries.some(
            (entry: IntersectionObserverEntry) => entry.isIntersecting,
          );
          if (!visible) {
            if (running) {
              running = false;
              cancelAnimationFrame(frame);
              pausedAt = performance.now();
            }
            return;
          }
          if (finished) {
            observer?.disconnect();
            return;
          }
          if (!started) {
            started = true;
            running = true;
            frame = requestAnimationFrame(loop);
            return;
          }
          if (pausedAt > 0) {
            startedAt += performance.now() - pausedAt;
            pausedAt = 0;
          }
          if (!running) {
            running = true;
            frame = requestAnimationFrame(loop);
          }
        },
        { threshold: 0.25 },
      );
    }

    resize();

    if (reduced) {
      finished = true;
      draw(TOTAL_DURATION);
    } else if (observer === null) {
      started = true;
      running = true;
      frame = requestAnimationFrame(loop);
    } else {
      observer.observe(canvas);
    }

    window.addEventListener('resize', resize, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener('resize', resize);
    };
  }, [before, after]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={className ?? 'absolute inset-0 h-full w-full'}
    />
  );
}
