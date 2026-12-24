import { useEffect, useRef } from 'react';

import {
  DIPPER_LINKS,
  projectHeroDipper,
  type ProjectedPoint,
} from '../heroDipper';

const INTRO_MS = 4_200;
const SETTLE_MS = 3_000;
const FPS_DEGRADE = 42;

interface Rgb {
  r: number;
  g: number;
  b: number;
}

interface Palette {
  star: Rgb;
  fg: Rgb;
  accent: Rgb;
  accentSoft: Rgb;
  white: Rgb;
}

interface SkyStar {
  x: number;
  y: number;
  size: number;
  alpha: number;
  warm: boolean;
  phase: number;
}

interface ConstellationStar {
  x: number;
  y: number;
  radius: number;
  phase: number;
}

interface DustParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  targetX: number;
  targetY: number;
  size: number;
  baseAlpha: number;
  phase: number;
  warm: boolean;
}

interface Meteor {
  x: number;
  y: number;
  angle: number;
  length: number;
  startAt: number;
  duration: number;
  alpha: number;
}

interface HeroScene {
  width: number;
  height: number;
  centerX: number;
  centerY: number;
  compact: boolean;
  stars: ConstellationStar[];
  links: [number, number][];
  main: ProjectedPoint;
  dust: DustParticle[];
  sky: SkyStar[];
}

interface SpriteSet {
  glow: HTMLCanvasElement;
  starGlow: HTMLCanvasElement;
  ray: HTMLCanvasElement;
}

interface DrawState {
  elapsed: number;
  pointerX: number;
  pointerY: number;
  degraded: boolean;
  meteor: Meteor | null;
}

const clamp01 = (value: number): number => Math.max(0, Math.min(1, value));
const easeOutCubic = (value: number): number => 1 - (1 - value) ** 3;
const easeOutQuint = (value: number): number => 1 - (1 - value) ** 5;

const mulberry32 = (seed: number): (() => number) => {
  let value = seed >>> 0;
  return (): number => {
    value = (value + 0x6d2b79f5) >>> 0;
    let next = value;
    next = Math.imul(next ^ (next >>> 15), next | 1);
    next ^= next + Math.imul(next ^ (next >>> 7), next | 61);
    return ((next ^ (next >>> 14)) >>> 0) / 4_294_967_296;
  };
};

const rgba = (color: Rgb, alpha: number): string =>
  `rgba(${color.r}, ${color.g}, ${color.b}, ${alpha})`;

const parseHex = (value: string): Rgb | null => {
  const hex = value.replace('#', '').trim();
  if (hex.length === 3) {
    const red = Number.parseInt(hex[0] + hex[0], 16);
    const green = Number.parseInt(hex[1] + hex[1], 16);
    const blue = Number.parseInt(hex[2] + hex[2], 16);
    if (Number.isNaN(red) || Number.isNaN(green) || Number.isNaN(blue)) {
      return null;
    }
    return { r: red, g: green, b: blue };
  }
  if (hex.length !== 6) return null;
  const red = Number.parseInt(hex.slice(0, 2), 16);
  const green = Number.parseInt(hex.slice(2, 4), 16);
  const blue = Number.parseInt(hex.slice(4, 6), 16);
  if (Number.isNaN(red) || Number.isNaN(green) || Number.isNaN(blue)) {
    return null;
  }
  return { r: red, g: green, b: blue };
};

const readPalette = (): Palette | null => {
  const styles = getComputedStyle(document.documentElement);
  const token = (name: string): string =>
    styles.getPropertyValue(name).trim();
  const fg = parseHex(token('--bd-fg'));
  const accent = parseHex(token('--bd-accent'));
  const accentSoft = parseHex(token('--bd-accent-soft'));
  const star = parseHex(token('--bd-star')) ?? fg;
  const white = parseHex(token('--bd-white')) ?? star;
  if (!fg || !accent || !accentSoft || !star || !white) return null;
  return { star, fg, accent, accentSoft, white };
};

const makeGlowSprite = (
  color: Rgb,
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

const makeRaySprite = (color: Rgb): HTMLCanvasElement => {
  const size = 128;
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
    60,
  );
  glow.addColorStop(0, rgba(color, 0.24));
  glow.addColorStop(0.22, rgba(color, 0.1));
  glow.addColorStop(0.62, rgba(color, 0.025));
  glow.addColorStop(1, rgba(color, 0));
  context.fillStyle = glow;
  context.fillRect(0, 0, size, size);

  context.globalCompositeOperation = 'lighter';
  context.strokeStyle = rgba(color, 0.58);
  context.lineWidth = 1;
  for (let index = 0; index < 4; index += 1) {
    const angle = (Math.PI / 2) * index;
    context.beginPath();
    context.moveTo(
      center + Math.cos(angle) * 7,
      center + Math.sin(angle) * 7,
    );
    context.lineTo(
      center + Math.cos(angle) * 60,
      center + Math.sin(angle) * 60,
    );
    context.stroke();
  }
  return sprite;
};

const STAR_RADII = [2.4, 2.2, 2.2, 3, 2.6, 2.2, 2.6] as const;

const buildScene = (
  width: number,
  height: number,
  lowEnd: boolean,
  settled: boolean,
): HeroScene => {
  const random = mulberry32(0x0b1d0);
  const compact = width < 768;
  const projected = projectHeroDipper(width, height);
  const xs: number[] = projected.stars.map((star: ProjectedPoint) => star.x);
  const ys: number[] = projected.stars.map((star: ProjectedPoint) => star.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const bboxWidth = Math.max(maxX - minX, 1);
  const targetX = compact ? width * 0.64 : width * 0.7;
  const targetY = compact ? height * 0.3 : height * 0.48;
  const maxSpan = compact ? width * 0.34 : Math.min(width * 0.4, 660);
  const scale = Math.min(1, maxSpan / bboxWidth);
  const offsetX = targetX - ((minX + maxX) / 2) * scale;
  const offsetY = targetY - ((minY + maxY) / 2) * scale;
  const toScreen = (point: ProjectedPoint): ProjectedPoint => ({
    x: point.x * scale + offsetX,
    y: point.y * scale + offsetY,
  });
  const starPositions = projected.stars.map(toScreen);
  const main = toScreen(projected.main);
  const centerX = ((minX + maxX) / 2) * scale + offsetX;
  const centerY = ((minY + maxY) / 2) * scale + offsetY;

  const stars: ConstellationStar[] = starPositions.map(
    (star: ProjectedPoint, index: number) => ({
      x: star.x,
      y: star.y,
      radius: STAR_RADII[index] ?? 2.5,
      phase: random() * Math.PI * 2,
    }),
  );

  const dustCount = compact ? 84 : lowEnd ? 112 : 168;
  const dust: DustParticle[] = Array.from(
    { length: dustCount },
    (_: unknown, index: number) => {
      const target = stars[index % stars.length];
      const angle = random() * Math.PI * 2;
      const startRadius = 22 + random() * 86;
      const targetX = target.x + (random() - 0.5) * 24;
      const targetY = target.y + (random() - 0.5) * 24;
      const startX = centerX + Math.cos(angle) * startRadius;
      const startY = centerY + Math.sin(angle) * startRadius;
      return {
        x: settled ? targetX : startX,
        y: settled ? targetY : startY,
        vx: settled ? 0 : Math.cos(angle) * 18 - Math.sin(angle) * 38,
        vy: settled ? 0 : Math.sin(angle) * 18 + Math.cos(angle) * 38,
        targetX,
        targetY,
        size: 0.5 + random() * 1.2,
        baseAlpha: 0.14 + random() * 0.46,
        phase: random() * Math.PI * 2,
        warm: random() < 0.32,
      };
    },
  );

  const skyCount = compact ? 170 : lowEnd ? 200 : 300;
  const sky: SkyStar[] = Array.from(
    { length: skyCount },
    (_: unknown, index: number) => {
      const layer =
        index < skyCount * 0.46
          ? 'far'
          : index < skyCount * 0.8
            ? 'mid'
            : 'near';
      return {
        x: random(),
        y: random(),
        size:
          layer === 'far'
            ? 0.35 + random() * 0.45
            : layer === 'mid'
              ? 0.65 + random() * 0.75
              : 1.1 + random() * 1.1,
        alpha:
          layer === 'far'
            ? 0.1 + random() * 0.18
            : layer === 'mid'
              ? 0.18 + random() * 0.24
              : 0.32 + random() * 0.32,
        warm: index % 17 === 0,
        phase: random() * Math.PI * 2,
      };
    },
  );

  return {
    width,
    height,
    centerX,
    centerY,
    compact,
    stars,
    links: DIPPER_LINKS,
    main,
    dust,
    sky,
  };
};

const stepDust = (
  dust: DustParticle[],
  dt: number,
  elapsed: number,
): void => {
  const gathering = elapsed > 280 && elapsed < SETTLE_MS;
  const relaxing = elapsed >= SETTLE_MS;
  if (!gathering && !relaxing) return;
  const stiffness = gathering ? 24 : 2.2;
  const damping = gathering ? 8.6 : 3.4;
  dust.forEach((particle: DustParticle) => {
    const ax = (particle.targetX - particle.x) * stiffness;
    const ay = (particle.targetY - particle.y) * stiffness;
    particle.vx += (ax - particle.vx * damping) * dt;
    particle.vy += (ay - particle.vy * damping) * dt;
    particle.x += particle.vx * dt;
    particle.y += particle.vy * dt;
  });
};

const drawLink = (
  context: CanvasRenderingContext2D,
  from: ConstellationStar,
  to: ConstellationStar,
  progress: number,
  palette: Palette,
  alpha: number,
): void => {
  if (progress <= 0) return;
  context.beginPath();
  context.moveTo(from.x, from.y);
  context.lineTo(
    from.x + (to.x - from.x) * progress,
    from.y + (to.y - from.y) * progress,
  );
  context.strokeStyle = rgba(palette.accent, alpha);
  context.lineWidth = 1;
  context.stroke();
};

const drawScene = (
  context: CanvasRenderingContext2D,
  scene: HeroScene,
  palette: Palette,
  sprites: SpriteSet,
  dpr: number,
  state: DrawState,
): void => {
  const { width, height, stars, links, main, dust, sky } = scene;
  const { elapsed, pointerX, pointerY, degraded, meteor } = state;
  const time = elapsed / 1000;

  context.setTransform(dpr, 0, 0, dpr, 0, 0);
  context.clearRect(0, 0, width, height);

  const skyAlpha = easeOutCubic(clamp01(elapsed / 900));
  sky.forEach((star: SkyStar) => {
    const twinkle = 0.84 + 0.16 * Math.sin(time * 0.8 + star.phase);
    context.globalAlpha = star.alpha * skyAlpha * twinkle;
    context.fillStyle = rgba(
      star.warm ? palette.accentSoft : palette.fg,
      1,
    );
    context.beginPath();
    context.arc(star.x * width, star.y * height, star.size, 0, Math.PI * 2);
    context.fill();
  });

  context.save();
  context.translate(pointerX, pointerY);

  const dustAppear = easeOutCubic(clamp01(elapsed / 500));
  dust.forEach((particle: DustParticle, index: number) => {
    if (degraded && index % 2 !== 0) return;
    const twinkle = 0.7 + 0.3 * Math.sin(time * 1.25 + particle.phase);
    context.globalAlpha =
      particle.baseAlpha * dustAppear * (0.55 + 0.45 * twinkle);
    context.fillStyle = rgba(
      particle.warm
        ? palette.accentSoft
        : particle.baseAlpha > 0.4
          ? palette.star
          : palette.fg,
      1,
    );
    context.beginPath();
    context.arc(particle.x, particle.y, particle.size, 0, Math.PI * 2);
    context.fill();
  });

  context.globalAlpha = 1;
  links.forEach(([fromIndex, toIndex]: [number, number], index: number) => {
    const progress = easeOutCubic(
      clamp01((elapsed - 1_050 - index * 90) / 520),
    );
    const from = stars[fromIndex];
    const to = stars[toIndex];
    drawLink(
      context,
      from,
      to,
      progress,
      palette,
      0.24 + progress * 0.18,
    );
    if (progress >= 1) {
      const pulse = (time * 0.34 + index * 0.19) % 1;
      const px = from.x + (to.x - from.x) * pulse;
      const py = from.y + (to.y - from.y) * pulse;
      context.save();
      context.globalCompositeOperation = 'lighter';
      context.globalAlpha = 0.55 * Math.sin(pulse * Math.PI);
      context.fillStyle = rgba(palette.star, 1);
      context.beginPath();
      context.arc(px, py, 1.5, 0, Math.PI * 2);
      context.fill();
      context.restore();
    }
  });

  stars.forEach((star: ConstellationStar, index: number) => {
    const appear = clamp01((elapsed - 650 - index * 90) / 460);
    if (appear <= 0) return;
    const twinkle = 0.84 + 0.16 * Math.sin(time * 0.95 + star.phase);
    const scale = 0.72 + appear * 0.28;
    const glowSize = (28 + star.radius * 10) * scale;
    context.save();
    context.globalCompositeOperation = 'lighter';
    context.globalAlpha = appear * 0.7 * twinkle;
    context.drawImage(
      sprites.starGlow,
      star.x - glowSize / 2,
      star.y - glowSize / 2,
      glowSize,
      glowSize,
    );
    context.restore();

    context.globalAlpha = appear * twinkle;
    context.fillStyle = rgba(palette.star, 1);
    context.beginPath();
    context.arc(star.x, star.y, star.radius * scale, 0, Math.PI * 2);
    context.fill();

    const flash = clamp01(1 - (elapsed - 650 - index * 90) / 260);
    if (flash > 0 && elapsed >= 650 + index * 90) {
      context.save();
      context.globalCompositeOperation = 'lighter';
      context.globalAlpha = flash * 0.6;
      context.fillStyle = rgba(palette.white, 1);
      context.beginPath();
      context.arc(star.x, star.y, star.radius * scale * 1.8, 0, Math.PI * 2);
      context.fill();
      context.restore();
    }
  });

  const mainAppear = easeOutCubic(clamp01((elapsed - 1_950) / 700));
  if (mainAppear > 0) {
    const settle = easeOutQuint(clamp01((elapsed - 3_100) / 800));
    const breathing = 1 + 0.035 * Math.sin(time * 1.05);
    const scale = (0.66 + mainAppear * 0.34 + settle * 0.05) * breathing;
    const halo = 92 * scale;
    context.save();
    context.globalCompositeOperation = 'lighter';
    context.globalAlpha = mainAppear * 0.82;
    context.drawImage(
      sprites.glow,
      main.x - halo,
      main.y - halo,
      halo * 2,
      halo * 2,
    );
    context.globalAlpha = mainAppear * 0.92;
    const raySize = 128 * scale;
    context.drawImage(
      sprites.ray,
      main.x - raySize / 2,
      main.y - raySize / 2,
      raySize,
      raySize,
    );
    context.restore();

    context.globalAlpha = mainAppear;
    context.fillStyle = rgba(palette.white, 1);
    context.beginPath();
    context.arc(main.x, main.y, 3.2 * scale, 0, Math.PI * 2);
    context.fill();
  }

  context.restore();

  if (meteor) {
    const local = elapsed - meteor.startAt;
    if (local >= 0 && local <= meteor.duration) {
      const progress = clamp01(local / meteor.duration);
      const headX =
        meteor.x + Math.cos(meteor.angle) * meteor.length * progress;
      const headY =
        meteor.y + Math.sin(meteor.angle) * meteor.length * progress;
      const tailLength = meteor.length * 0.26;
      const tailX = headX - Math.cos(meteor.angle) * tailLength;
      const tailY = headY - Math.sin(meteor.angle) * tailLength;
      context.globalAlpha = (1 - progress) * meteor.alpha;
      context.strokeStyle = rgba(palette.fg, 1);
      context.lineWidth = 1;
      context.beginPath();
      context.moveTo(tailX, tailY);
      context.lineTo(headX, headY);
      context.stroke();
      context.globalAlpha = (1 - progress) * meteor.alpha * 0.9;
      context.beginPath();
      context.arc(headX, headY, 1.4, 0, Math.PI * 2);
      context.fillStyle = rgba(palette.star, 1);
      context.fill();
    }
  }

  context.globalAlpha = 1;
};

export default function HeroCosmosCanvas({
  className,
}: {
  className?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext('2d');
    if (!context) return;
    const palette = readPalette();
    if (!palette) return;

    const reduced = window.matchMedia(
      '(prefers-reduced-motion: reduce)',
    ).matches;
    const lowEnd = (navigator.hardwareConcurrency || 8) <= 4;
    const sprites: SpriteSet = {
      glow: makeGlowSprite(palette.accentSoft, 128, 0.46),
      starGlow: makeGlowSprite(palette.star, 32, 0.22),
      ray: makeRaySprite(palette.star),
    };
    const meteorRandom = mulberry32(0x5eed);

    let width = 1;
    let height = 1;
    let dpr = 1;
    let scene = buildScene(1, 1, lowEnd, false);
    let elapsed = 0;
    let lastNow = 0;
    let frame = 0;
    let running = false;
    let visible = true;
    let degraded = false;
    let sampleStart = 0;
    let sampleFrames = 0;
    let pointerTargetX = 0;
    let pointerTargetY = 0;
    let pointerX = 0;
    let pointerY = 0;
    let meteor: Meteor | null = null;
    let nextMeteorAt = 1_300;

    const drawNow = (): void => {
      drawScene(context, scene, palette, sprites, dpr, {
        elapsed,
        pointerX: reduced ? 0 : pointerX,
        pointerY: reduced ? 0 : pointerY,
        degraded,
        meteor: reduced ? null : meteor,
      });
    };

    const updateMeteor = (currentElapsed: number): void => {
      if (meteor && currentElapsed > meteor.startAt + meteor.duration) {
        meteor = null;
        nextMeteorAt =
          currentElapsed + (lowEnd ? 9_500 : 4_800 + meteorRandom() * 3_200);
      }
      if (!meteor && currentElapsed >= nextMeteorAt) {
        const fromRight = meteorRandom() > 0.45;
        const startX = fromRight
          ? width * (0.62 + meteorRandom() * 0.32)
          : width * (0.06 + meteorRandom() * 0.3);
        const startY = height * (0.06 + meteorRandom() * 0.3);
        const angle = fromRight
          ? Math.PI * (0.76 + meteorRandom() * 0.08)
          : Math.PI * (0.12 + meteorRandom() * 0.08);
        const length = Math.min(
          220,
          width * (0.16 + meteorRandom() * 0.07),
        );
        meteor = {
          x: startX,
          y: startY,
          angle,
          length,
          startAt: currentElapsed,
          duration: 900 + meteorRandom() * 320,
          alpha: 0.5 + meteorRandom() * 0.22,
        };
      }
    };

    const resize = (): void => {
      width = Math.max(1, canvas.clientWidth || window.innerWidth);
      height = Math.max(1, canvas.clientHeight || window.innerHeight);
      const backingLimit = Math.sqrt(3_600_000 / (width * height));
      dpr = Math.max(
        0.75,
        Math.min(window.devicePixelRatio || 1, 1.6, backingLimit),
      );
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      scene = buildScene(
        width,
        height,
        lowEnd,
        reduced || elapsed >= SETTLE_MS,
      );
      if (reduced) {
        elapsed = INTRO_MS;
      }
      if (reduced || !running) {
        drawNow();
      }
    };

    const loop = (now: number): void => {
      if (!running) return;
      if (lastNow === 0) lastNow = now;
      const wallDelta = Math.max((now - lastNow) / 1000, 0);
      const dt = Math.min(wallDelta, 1 / 30);
      lastNow = now;
      elapsed += Math.min(wallDelta, 0.5) * 1000;
      if (canvas.dataset.heroRitual !== 'settled' && elapsed >= INTRO_MS) {
        canvas.dataset.heroRitual = 'settled';
      }
      stepDust(scene.dust, dt, elapsed);
      updateMeteor(elapsed);
      const damping = 1 - Math.exp(-6 * dt);
      pointerX += (pointerTargetX - pointerX) * damping;
      pointerY += (pointerTargetY - pointerY) * damping;
      drawNow();

      if (!degraded && elapsed >= 700 && elapsed < 2_700) {
        if (sampleStart === 0) sampleStart = now;
        sampleFrames += 1;
        if (now - sampleStart >= 500) {
          const fps = (sampleFrames * 1_000) / (now - sampleStart);
          if (fps < FPS_DEGRADE) degraded = true;
          sampleStart = now;
          sampleFrames = 0;
        }
      }
      frame = requestAnimationFrame(loop);
    };

    const syncLoop = (): void => {
      const shouldRun = !reduced && visible && !document.hidden;
      if (shouldRun && !running) {
        running = true;
        lastNow = 0;
        frame = requestAnimationFrame(loop);
      } else if (!shouldRun && running) {
        running = false;
        cancelAnimationFrame(frame);
        frame = 0;
      }
    };

    const onPointerMove = (event: PointerEvent): void => {
      if (reduced) return;
      const rect = canvas.getBoundingClientRect();
      pointerTargetX = Math.max(
        -10,
        Math.min(10, ((event.clientX - rect.left) / rect.width - 0.5) * 20),
      );
      pointerTargetY = Math.max(
        -8,
        Math.min(8, ((event.clientY - rect.top) / rect.height - 0.5) * 16),
      );
    };

    const visibilityObserver = new IntersectionObserver(
      (entries: IntersectionObserverEntry[]) => {
        const [entry] = entries;
        if (!entry) return;
        visible = entry.isIntersecting;
        syncLoop();
      },
      { threshold: 0.01 },
    );

    resize();
    canvas.dataset.heroRitual = reduced ? 'static' : 'running';
    window.addEventListener('resize', resize, { passive: true });

    if (!reduced) {
      visibilityObserver.observe(canvas);
      document.addEventListener('visibilitychange', syncLoop);
      window.addEventListener('pointermove', onPointerMove, {
        passive: true,
      });
      syncLoop();
    }

    return () => {
      running = false;
      cancelAnimationFrame(frame);
      visibilityObserver.disconnect();
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('visibilitychange', syncLoop);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={className ?? 'absolute inset-0 h-full w-full'}
    />
  );
}
