import { useEffect, useRef } from 'react';

import { reliabilityMarks } from '@/data/beidou';

const DURATION = 2_200;
const TRAVEL_START = 560;
const TRAVEL_DURATION = 900;
const LAND_AT = TRAVEL_START + TRAVEL_DURATION;
const PAD_Y = 20;
const AXIS_RATIO = 0.24;
const AXIS_MIN_X = 38;
const AXIS_MAX_X = 72;
const START_VALUE = 0.5;
const TARGET_VALUE = 0.75;

type Rgb = [number, number, number];

interface TokenBag {
  bg: Rgb;
  accent: Rgb;
  accentSoft: Rgb;
  fg: Rgb;
  muted: Rgb;
  star: Rgb;
}

interface ScaleGeometry {
  width: number;
  height: number;
  axisX: number;
  topY: number;
  bottomY: number;
}

interface Speck {
  x: number;
  y: number;
  size: number;
  alpha: number;
}

interface ReliabilityScaleProps {
  marks?: number[];
  className?: string;
}

const FALLBACK: TokenBag = {
  bg: [7, 11, 20],
  accent: [232, 163, 61],
  accentSoft: [240, 196, 124],
  fg: [223, 231, 245],
  muted: [154, 167, 189],
  star: [244, 239, 228],
};

const SPECK_LAYOUT: Speck[] = [
  { x: -24, y: 0.06, size: 0.9, alpha: 0.32 },
  { x: 11, y: 0.13, size: 0.7, alpha: 0.24 },
  { x: -18, y: 0.22, size: 1.1, alpha: 0.28 },
  { x: 14, y: 0.31, size: 0.8, alpha: 0.34 },
  { x: -27, y: 0.39, size: 0.8, alpha: 0.22 },
  { x: 9, y: 0.47, size: 1, alpha: 0.3 },
  { x: -14, y: 0.56, size: 0.7, alpha: 0.26 },
  { x: 12, y: 0.63, size: 0.9, alpha: 0.22 },
  { x: -25, y: 0.71, size: 1.1, alpha: 0.34 },
  { x: 8, y: 0.79, size: 0.8, alpha: 0.26 },
  { x: -19, y: 0.86, size: 0.7, alpha: 0.24 },
  { x: 13, y: 0.93, size: 1, alpha: 0.3 },
];

const clamp01 = (value: number): number => Math.max(0, Math.min(1, value));
const easeOutCubic = (value: number): number => 1 - (1 - value) ** 3;
const easeOutBack = (value: number): number => {
  const overshoot = 1.70158;
  const shifted = value - 1;
  return 1 + (overshoot + 1) * shifted ** 3 + overshoot * shifted ** 2;
};

const rgba = (rgb: Rgb, alpha: number): string =>
  `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${clamp01(alpha)})`;

const parseTokenColor = (raw: string): Rgb | null => {
  const value = raw.trim();
  if (value === '') return null;
  if (value.startsWith('#')) {
    const hex = value.slice(1);
    const expanded =
      hex.length === 3
        ? hex.split('').map((char: string) => `${char}${char}`).join('')
        : hex;
    if (expanded.length < 6) return null;
    const red = Number.parseInt(expanded.slice(0, 2), 16);
    const green = Number.parseInt(expanded.slice(2, 4), 16);
    const blue = Number.parseInt(expanded.slice(4, 6), 16);
    if (Number.isNaN(red) || Number.isNaN(green) || Number.isNaN(blue)) {
      return null;
    }
    return [red, green, blue];
  }
  const match = value.match(/rgba?\(([^)]+)\)/i);
  if (!match) return null;
  const parts = match[1]
    .split(',')
    .map((part: string) => Number.parseFloat(part.trim()));
  if (parts.length < 3) return null;
  const [red, green, blue]: number[] = parts;
  if (Number.isNaN(red) || Number.isNaN(green) || Number.isNaN(blue)) {
    return null;
  }
  return [Math.round(red), Math.round(green), Math.round(blue)];
};

const readPalette = (): TokenBag => {
  const styles =
    typeof window === 'undefined'
      ? null
      : window.getComputedStyle(document.documentElement);
  const read = (name: string, fallback: Rgb): Rgb => {
    if (!styles) return fallback;
    const parsed = parseTokenColor(styles.getPropertyValue(name));
    return parsed ?? fallback;
  };
  return {
    bg: read('--bd-bg', FALLBACK.bg),
    accent: read('--bd-accent', FALLBACK.accent),
    accentSoft: read('--bd-accent-soft', FALLBACK.accentSoft),
    fg: read('--bd-fg', FALLBACK.fg),
    muted: read('--bd-fg-muted', FALLBACK.muted),
    star: read('--bd-star', FALLBACK.star),
  };
};

const makeGlowSprite = (
  rgb: Rgb,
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
  gradient.addColorStop(0, rgba(rgb, centerAlpha));
  gradient.addColorStop(0.2, rgba(rgb, centerAlpha * 0.48));
  gradient.addColorStop(0.5, rgba(rgb, centerAlpha * 0.12));
  gradient.addColorStop(1, rgba(rgb, 0));
  context.fillStyle = gradient;
  context.fillRect(0, 0, sprite.width, sprite.height);
  return sprite;
};

const buildGeometry = (width: number, height: number): ScaleGeometry => {
  const topY = Math.min(PAD_Y, height / 4);
  const bottomY = Math.max(height - PAD_Y, topY + 1);
  const axisX = Math.min(AXIS_MAX_X, Math.max(AXIS_MIN_X, width * AXIS_RATIO));
  return { width, height, axisX, topY, bottomY };
};

export default function ReliabilityScale({
  marks = reliabilityMarks,
  className,
}: ReliabilityScaleProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext('2d');
    if (!context) return;

    const palette = readPalette();
    const glowSprite = makeGlowSprite(palette.accentSoft, 64, 0.58);
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let geometry = buildGeometry(1, 1);
    let dpr = 1;
    let frame = 0;
    let startedAt = 0;
    let started = false;
    let finished = false;
    let observer: IntersectionObserver | null = null;

    const yFor = (value: number): number =>
      geometry.bottomY - value * (geometry.bottomY - geometry.topY);

    const drawRays = (
      centerX: number,
      centerY: number,
      length: number,
      alpha: number,
      width: number,
    ): void => {
      if (alpha <= 0) return;
      context.save();
      context.strokeStyle = rgba(palette.accentSoft, alpha);
      context.lineWidth = width;
      context.lineCap = 'round';
      context.beginPath();
      context.moveTo(centerX, centerY - length);
      context.lineTo(centerX, centerY + length);
      context.moveTo(centerX - length * 0.82, centerY);
      context.lineTo(centerX + length * 0.82, centerY);
      context.stroke();
      context.restore();
    };

    const render = (elapsed: number): void => {
      const { width, height, axisX, topY, bottomY } = geometry;
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      context.clearRect(0, 0, width, height);

      const axisReveal = easeOutCubic(clamp01(elapsed / 420));
      const travel = easeOutBack(
        clamp01((elapsed - TRAVEL_START) / TRAVEL_DURATION),
      );
      const landed = elapsed >= LAND_AT;
      const landAppear = clamp01((elapsed - (LAND_AT - 100)) / 320);
      const landScale = 0.72 + easeOutCubic(landAppear) * 0.28;
      const pulse = clamp01((elapsed - LAND_AT) / (DURATION - LAND_AT));
      const flare = landed ? clamp01(1 - (elapsed - LAND_AT) / 440) : 0;
      const targetY = yFor(TARGET_VALUE);
      const startY = yFor(START_VALUE);

      context.save();
      context.lineCap = 'round';

      const speckAlpha = clamp01(axisReveal * 1.3);
      if (speckAlpha > 0) {
        SPECK_LAYOUT.forEach((speck: Speck) => {
          context.beginPath();
          context.arc(
            axisX + speck.x,
            bottomY - speck.y * (bottomY - topY),
            speck.size,
            0,
            Math.PI * 2,
          );
          context.fillStyle = rgba(palette.star, speck.alpha * speckAlpha);
          context.fill();
        });
      }

      context.beginPath();
      context.moveTo(axisX, bottomY);
      context.lineTo(axisX, bottomY - axisReveal * (bottomY - topY));
      context.strokeStyle = rgba(palette.muted, 0.2);
      context.lineWidth = 1.5;
      context.stroke();

      context.save();
      context.lineCap = 'round';
      marks.forEach((mark: number) => {
        const draw = easeOutCubic(clamp01((axisReveal * 1.2 - mark) / 0.2));
        if (draw <= 0) return;
        const y = yFor(mark);
        const highlight = mark === START_VALUE || mark === TARGET_VALUE;
        context.beginPath();
        context.moveTo(axisX - 5 * draw, y);
        context.lineTo(axisX + 8 * draw, y);
        context.strokeStyle = highlight
          ? rgba(palette.accentSoft, 0.85)
          : rgba(palette.muted, 0.5);
        context.lineWidth = highlight ? 1.4 : 1;
        context.stroke();
      });
      context.restore();

      const settled = clamp01(axisReveal / START_VALUE);
      if (settled > 0) {
        const gradient = context.createLinearGradient(0, bottomY, 0, startY);
        gradient.addColorStop(0, rgba(palette.accent, 0.22));
        gradient.addColorStop(1, rgba(palette.accent, 0.7));
        context.beginPath();
        context.moveTo(axisX, bottomY);
        context.lineTo(axisX, bottomY - settled * (bottomY - startY));
        context.strokeStyle = gradient;
        context.lineWidth = 2;
        context.stroke();
      }

      const headRoom = clamp01((axisReveal - TARGET_VALUE) / 0.25);
      if (headRoom > 0.02) {
        context.save();
        context.setLineDash([3, 7]);
        context.beginPath();
        context.moveTo(axisX, targetY);
        context.lineTo(axisX, targetY - headRoom * (targetY - topY));
        context.strokeStyle = rgba(palette.muted, 0.4);
        context.lineWidth = 1.5;
        context.stroke();
        context.restore();
      }

      const startAppear = clamp01((axisReveal - START_VALUE) / 0.16);
      if (startAppear > 0) {
        context.beginPath();
        context.arc(axisX, startY, 4.5, 0, Math.PI * 2);
        context.fillStyle = rgba(palette.bg, 1);
        context.fill();
        context.strokeStyle = rgba(palette.fg, 0.55 * startAppear);
        context.lineWidth = 1.5;
        context.stroke();
        if (travel > 0) {
          context.beginPath();
          context.arc(axisX, startY, 2, 0, Math.PI * 2);
          context.fillStyle = rgba(palette.accentSoft, 0.9 * startAppear);
          context.fill();
        }
      }

      if (!landed && axisReveal > TARGET_VALUE) {
        context.beginPath();
        context.arc(axisX, targetY, 5.5, 0, Math.PI * 2);
        context.strokeStyle = rgba(palette.accentSoft, 0.38);
        context.lineWidth = 1;
        context.stroke();
      }

      if (elapsed >= TRAVEL_START && !landed) {
        const pointValue =
          START_VALUE + (TARGET_VALUE - START_VALUE) * travel;
        const pointY = yFor(pointValue);

        const laneGradient = context.createLinearGradient(0, startY, 0, targetY);
        laneGradient.addColorStop(0, rgba(palette.accent, 0.55));
        laneGradient.addColorStop(1, rgba(palette.accentSoft, 1));
        context.beginPath();
        context.moveTo(axisX, startY);
        context.lineTo(axisX, pointY);
        context.strokeStyle = laneGradient;
        context.lineWidth = 2.5;
        context.stroke();

        const trailLength = 14;
        const trailStart = Math.min(pointY + trailLength, startY);
        const trailGradient = context.createLinearGradient(0, trailStart, 0, pointY);
        trailGradient.addColorStop(0, rgba(palette.accentSoft, 0));
        trailGradient.addColorStop(1, rgba(palette.accentSoft, 0.5));
        context.beginPath();
        context.moveTo(axisX, trailStart);
        context.lineTo(axisX, pointY);
        context.strokeStyle = trailGradient;
        context.lineWidth = 2.5;
        context.stroke();

        context.save();
        context.globalCompositeOperation = 'lighter';
        context.globalAlpha = 0.85;
        context.drawImage(glowSprite, axisX - 16, pointY - 16, 32, 32);
        context.restore();

        drawRays(axisX, pointY, 7, 0.75, 1.1);

        context.beginPath();
        context.arc(axisX, pointY, 2.4, 0, Math.PI * 2);
        context.fillStyle = rgba(palette.star, 0.95);
        context.fill();
      }

      if (landAppear > 0) {
        if (flare > 0) {
          const flareSize = 64 * (0.5 + flare * 0.5);
          context.save();
          context.globalCompositeOperation = 'lighter';
          context.globalAlpha = flare * 0.55;
          context.drawImage(
            glowSprite,
            axisX - flareSize / 2,
            targetY - flareSize / 2,
            flareSize,
            flareSize,
          );
          context.restore();
        }

        context.save();
        context.globalCompositeOperation = 'lighter';
        context.globalAlpha = landAppear * 0.92;
        const glowSize = 34 * landScale;
        context.drawImage(
          glowSprite,
          axisX - glowSize / 2,
          targetY - glowSize / 2,
          glowSize,
          glowSize,
        );
        context.restore();

        drawRays(axisX, targetY, 16 * landScale, 0.9 * landAppear, 1.3);

        context.beginPath();
        context.arc(axisX, targetY, 8 * landScale, 0, Math.PI * 2);
        context.strokeStyle = rgba(palette.accentSoft, 0.42 * landAppear);
        context.lineWidth = 1;
        context.stroke();

        context.beginPath();
        context.arc(axisX, targetY, 3.2 * landScale, 0, Math.PI * 2);
        context.fillStyle = rgba(palette.star, landAppear);
        context.fill();
      }

      if (landed && pulse < 1) {
        const pulseRadius = 9 + easeOutCubic(pulse) * 30;
        context.beginPath();
        context.arc(axisX, targetY, pulseRadius, 0, Math.PI * 2);
        context.strokeStyle = rgba(palette.accentSoft, (1 - pulse) * 0.58);
        context.lineWidth = 1.2;
        context.stroke();
      }

      context.restore();
    };

    const resize = (): void => {
      const width = Math.max(1, canvas.clientWidth || 1);
      const height = Math.max(1, canvas.clientHeight || 1);
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      geometry = buildGeometry(width, height);
      if (finished || reduced) {
        render(DURATION);
      } else {
        render(startedAt > 0 ? performance.now() - startedAt : 0);
      }
    };

    const loop = (now: number): void => {
      if (startedAt === 0) startedAt = now;
      const elapsed = now - startedAt;
      if (elapsed >= DURATION) {
        render(DURATION);
        finished = true;
        frame = 0;
        return;
      }
      render(elapsed);
      frame = requestAnimationFrame(loop);
    };

    const start = (): void => {
      if (started || finished) return;
      started = true;
      frame = requestAnimationFrame(loop);
    };

    resize();

    if (reduced) {
      finished = true;
      render(DURATION);
    } else if (typeof IntersectionObserver === 'undefined') {
      start();
    } else {
      observer = new IntersectionObserver(
        (entries: IntersectionObserverEntry[]) => {
          entries.forEach((entry: IntersectionObserverEntry) => {
            if (!entry.isIntersecting) return;
            start();
            observer?.disconnect();
            observer = null;
          });
        },
        { threshold: 0.35 },
      );
      observer.observe(canvas);
    }

    window.addEventListener('resize', resize, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', resize);
      observer?.disconnect();
    };
  }, [marks]);

  return (
    <div className={className ?? 'relative h-full w-full'}>
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="absolute inset-0 h-full w-full"
      />
      {marks.map((mark: number) => (
        <span
          key={mark}
          className={`absolute -translate-y-1/2 font-display text-xs leading-none tabular-nums ${
            mark === START_VALUE || mark === TARGET_VALUE
              ? 'text-bd-accent-soft'
              : 'text-bd-fg-muted'
          }`}
          style={{
            top: `calc(${PAD_Y}px + (100% - ${PAD_Y * 2}px) * ${1 - mark})`,
            left: `calc(clamp(${AXIS_MIN_X}px, ${AXIS_RATIO * 100}%, ${AXIS_MAX_X}px) + 16px)`,
          }}
        >
          {mark}
        </span>
      ))}
    </div>
  );
}
