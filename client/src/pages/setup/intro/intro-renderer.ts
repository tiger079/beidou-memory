import {
  INTRO_DRS_LOW_STREAK,
  INTRO_DRS_MIN_ELAPSED_MS,
  INTRO_DRS_WINDOW_MS,
  INTRO_FPS_DEGRADE,
  INTRO_FPS_STATIC,
  INTRO_MAX_DPR_BACKING_PIXELS,
  INTRO_NO_FRAME_TIMEOUT_MS,
  INTRO_PARALLAX_MAX,
  INTRO_STATIC_FADE_MS,
  INTRO_TIMINGS,
  type IntroProfile,
  type IntroQuality,
} from './intro-config';
import {
  createIntroScene,
  type IntroDust,
  type IntroMeteor,
  type IntroScene,
  type IntroSkyLayer,
  type IntroSkyStar,
  type IntroStar,
} from './intro-scene';

interface IntroColors {
  bg: string;
  fg: string;
  muted: string;
  accent: string;
  accentSoft: string;
  star: string;
}

export interface IntroRenderer {
  start: () => void;
  enter: () => void;
  destroy: () => void;
}

export interface IntroRendererOptions {
  profile: IntroProfile;
  getElapsed: () => number;
  getStarLabel: (labelKey: string) => string;
  onFrame?: (frame: number, elapsed: number) => void;
  onStatic?: () => void;
  onQuality?: (quality: IntroQuality) => void;
  onScale?: (scale: number) => void;
}

const clamp01 = (value: number): number => Math.max(0, Math.min(1, value));
const easeOutCubic = (value: number): number => 1 - (1 - value) ** 3;
const easeInOutCubic = (value: number): number =>
  value < 0.5 ? 4 * value ** 3 : 1 - (-2 * value + 2) ** 3 / 2;
const easeOutQuint = (value: number): number => 1 - (1 - value) ** 5;

const readColors = (): IntroColors => {
  const style = getComputedStyle(document.documentElement);
  const pick = (name: string, fallback: string): string =>
    style.getPropertyValue(name).trim() || fallback;
  return {
    bg: pick('--bd-bg', '#070b14'),
    fg: pick('--bd-fg', '#dfe7f5'),
    muted: pick('--bd-fg-muted', '#7e8ba6'),
    accent: pick('--bd-accent', '#e8a33d'),
    accentSoft: pick('--bd-accent-soft', '#f0c078'),
    star: '#f4efe4',
  };
};

const rgba = (hex: string, alpha: number): string => {
  const value = hex.replace('#', '');
  const normalized =
    value.length === 3
      ? value.split('').map((char: string) => `${char}${char}`).join('')
      : value;
  const red = Number.parseInt(normalized.slice(0, 2), 16);
  const green = Number.parseInt(normalized.slice(2, 4), 16);
  const blue = Number.parseInt(normalized.slice(4, 6), 16);
  return `rgba(${red}, ${green}, ${blue}, ${alpha})`;
};

const makeGlow = (
  color: string,
  radius: number,
  centerAlpha: number = 0.48,
): HTMLCanvasElement => {
  const sprite = document.createElement('canvas');
  sprite.width = radius * 2;
  sprite.height = radius * 2;
  const context = sprite.getContext('2d');
  if (!context) return sprite;
  const gradient = context.createRadialGradient(radius, radius, 0, radius, radius, radius);
  gradient.addColorStop(0, rgba(color, centerAlpha));
  gradient.addColorStop(0.18, rgba(color, centerAlpha * 0.46));
  gradient.addColorStop(0.55, rgba(color, centerAlpha * 0.12));
  gradient.addColorStop(1, rgba(color, 0));
  context.fillStyle = gradient;
  context.fillRect(0, 0, sprite.width, sprite.height);
  return sprite;
};

const makeRaySprite = (color: string): HTMLCanvasElement => {
  const size = 128;
  const center = size / 2;
  const sprite = document.createElement('canvas');
  sprite.width = size;
  sprite.height = size;
  const context = sprite.getContext('2d');
  if (!context) return sprite;

  const glow = context.createRadialGradient(center, center, 0, center, center, 58);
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
    context.moveTo(center + Math.cos(angle) * 7, center + Math.sin(angle) * 7);
    context.lineTo(center + Math.cos(angle) * 60, center + Math.sin(angle) * 60);
    context.stroke();
  }
  return sprite;
};

const makeSoftSprite = (color: string): HTMLCanvasElement =>
  makeGlow(color, 28, 0.2);

const drawLine = (
  context: CanvasRenderingContext2D,
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  progress: number,
  color: string,
  alpha: number,
): void => {
  if (progress <= 0) return;
  context.beginPath();
  context.moveTo(fromX, fromY);
  context.lineTo(fromX + (toX - fromX) * progress, fromY + (toY - fromY) * progress);
  context.strokeStyle = rgba(color, alpha);
  context.lineWidth = 1;
  context.stroke();
};

const drawLabelChars = (
  context: CanvasRenderingContext2D,
  star: IntroStar,
  index: number,
  elapsed: number,
  groupAlpha: number,
  color: string,
): void => {
  const chars = Array.from(star.label);
  context.font = '500 12px system-ui, -apple-system, BlinkMacSystemFont, sans-serif';
  context.textAlign = 'left';
  context.textBaseline = 'middle';
  const widths = chars.map((char: string) => context.measureText(char).width);
  const tracking = 0.8;
  const totalWidth = widths.reduce((sum: number, width: number) => sum + width, 0)
    + tracking * (chars.length - 1);
  let cursor = star.labelX < star.x ? star.labelX - totalWidth : star.labelX;
  const labelStart = 1_600 + index * 90;

  chars.forEach((char: string, charIndex: number) => {
    const charAlpha = clamp01(
      (elapsed - labelStart - charIndex * 30) / 160,
    );
    if (charAlpha > 0) {
      context.globalAlpha = groupAlpha * charAlpha * 0.9;
      context.fillStyle = color;
      context.fillText(char, cursor, star.labelY);
    }
    cursor += widths[charIndex] + tracking;
  });
  context.globalAlpha = 1;
};

const drawDust = (
  context: CanvasRenderingContext2D,
  scene: IntroScene,
  elapsed: number,
  colors: IntroColors,
  quality: IntroQuality,
): void => {
  if (elapsed < INTRO_TIMINGS.start || elapsed >= INTRO_TIMINGS.start + INTRO_TIMINGS.gather) {
    return;
  }
  const burstEnd = INTRO_TIMINGS.start + 260;
  const gatherStart = INTRO_TIMINGS.start + 260;
  const gatherProgress = clamp01(
    (elapsed - gatherStart) / (INTRO_TIMINGS.gather - 260),
  );
  const burstProgress = clamp01(
    (elapsed - INTRO_TIMINGS.start) / (burstEnd - INTRO_TIMINGS.start),
  );
  const easedGather = easeInOutCubic(gatherProgress);
  const easedBurst = easeOutCubic(burstProgress);

  const particleStep = quality === 'lowest' ? 3 : quality === 'low' ? 2 : 1;
  scene.dust.forEach((particle: IntroDust, index: number) => {
    if (particleStep > 1 && index % particleStep !== 0) return;
    const radial = particle.startRadius + 180 * easedBurst;
    const startX = scene.centerX + Math.cos(particle.angle) * radial;
    const startY = scene.centerY + Math.sin(particle.angle) * radial;
    const x = startX + (particle.targetX - startX) * easedGather;
    const y = startY + (particle.targetY - startY) * easedGather;
    const twinkle = 1 + Math.sin(elapsed * 0.006 + particle.phase) * particle.twinkle;
    context.globalAlpha = particle.alpha * twinkle * (1 - easedGather * 0.35);
    context.beginPath();
    context.arc(x, y, particle.size, 0, Math.PI * 2);
    context.fillStyle = particle.alpha > 0.4 ? colors.fg : colors.accentSoft;
    context.fill();
  });
  context.globalAlpha = 1;
};

const drawConstellation = (
  context: CanvasRenderingContext2D,
  scene: IntroScene,
  elapsed: number,
  colors: IntroColors,
  starSprite: HTMLCanvasElement,
  pointer: { x: number; y: number },
  parallaxEnabled: boolean,
): void => {
  if (elapsed < INTRO_TIMINGS.start) return;
  const camera = clamp01((elapsed - 2600) / 500);
  const groupScale = 1 - 0.38 * camera;
  const groupX = -10 * camera + (parallaxEnabled ? pointer.x * 0.25 : 0);
  const groupY = -24 * camera + (parallaxEnabled ? pointer.y * 0.25 : 0);
  let groupAlpha = 1;
  if (elapsed >= 2600) groupAlpha = 1 - 0.65 * clamp01((elapsed - 2600) / 500);
  if (elapsed >= 3400) groupAlpha = 0.35 * (1 - clamp01((elapsed - 3400) / 400));
  if (groupAlpha <= 0) return;

  context.save();
  context.translate(scene.centerX + groupX, scene.centerY + groupY);
  context.scale(groupScale, groupScale);
  context.translate(-scene.centerX, -scene.centerY);
  context.globalAlpha = groupAlpha;

  const lineAlpha = 0.28 + (elapsed < 2500 ? 0.06 : 0);
  scene.links.forEach(([from, to]: [number, number], index: number) => {
    const start = 1800 + index * 100;
    const progress = clamp01((elapsed - start) / 260);
    drawLine(
      context,
      scene.stars[from].x,
      scene.stars[from].y,
      scene.stars[to].x,
      scene.stars[to].y,
      progress,
      colors.accent,
      lineAlpha,
    );
  });

  scene.stars.forEach((star: IntroStar, index: number) => {
    const starStart = 1_500 + index * 90;
    const sinceStart = elapsed - starStart;
    const alpha = clamp01(sinceStart / 220);
    if (alpha <= 0) return;
    const scale = 0.72 + alpha * 0.28;
    const spriteSize = (32 + star.radius * 11)
      * scale
      * (0.86 + star.brightness * 0.14);

    context.save();
    context.globalCompositeOperation = 'lighter';
    context.globalAlpha = groupAlpha * alpha * 0.9;
    context.drawImage(
      starSprite,
      star.x - spriteSize / 2,
      star.y - spriteSize / 2,
      spriteSize,
      spriteSize,
    );
    context.restore();

    context.globalAlpha = groupAlpha * alpha;
    context.fillStyle = colors.star;
    context.beginPath();
    context.arc(star.x, star.y, star.radius * scale, 0, Math.PI * 2);
    context.fill();

    const flash = clamp01(1 - sinceStart / 180);
    if (flash > 0) {
      context.save();
      context.globalCompositeOperation = 'lighter';
      context.globalAlpha = groupAlpha * flash * 0.78;
      context.fillStyle = '#fffdf4';
      context.beginPath();
      context.arc(star.x, star.y, star.radius * scale * 1.7, 0, Math.PI * 2);
      context.fill();
      context.restore();
    }

    if (elapsed >= 1_600 + index * 90) {
      drawLabelChars(
        context,
        star,
        index,
        elapsed,
        groupAlpha,
        index === scene.stars.length - 1 ? colors.fg : colors.muted,
      );
    }
  });

  context.globalAlpha = 1;
  context.restore();
};

const drawSky = (
  context: CanvasRenderingContext2D,
  scene: IntroScene,
  elapsed: number,
  colors: IntroColors,
  profile: IntroProfile,
  quality: IntroQuality,
  pointer: { x: number; y: number },
  softSprite: HTMLCanvasElement,
): void => {
  if (elapsed < 2600) return;
  const alpha = clamp01((elapsed - 2600) / 1200);
  const layerFactor: Record<IntroSkyLayer, number> = { far: 0.25, mid: 0.55, near: 1 };
  const driftGain: Record<IntroSkyLayer, number> = { far: 0.7, mid: 1, near: 1.35 };

  const particleStep = quality === 'lowest' ? 3 : quality === 'low' ? 2 : 1;
  const parallaxEnabled = profile.parallax && quality === 'full';
  scene.sky.forEach((star: IntroSkyStar, index: number) => {
    if (particleStep > 1 && index % particleStep !== 0) return;
    const factor = layerFactor[star.layer];
    const pointerX = parallaxEnabled ? pointer.x * factor : 0;
    const pointerY = parallaxEnabled ? pointer.y * factor : 0;
    const driftX = Math.sin(elapsed * 0.00002 + star.phase) * 2.4 * driftGain[star.layer];
    const driftY = Math.cos(elapsed * 0.000018 + star.phase) * 1.6 * driftGain[star.layer];
    const x = star.x * scene.width + pointerX + driftX;
    const y = star.y * scene.height + pointerY + driftY;
    const twinkle = profile.flicker
      ? 1 + Math.sin(elapsed * 0.0016 + star.phase) * 0.16
      : 1;

    if (
      star.layer === 'near'
      && profile.softFocus
      && quality !== 'lowest'
      && star.size > 2.05
    ) {
      const softSize = star.size * 8;
      context.globalAlpha = alpha * star.alpha * 0.16;
      context.drawImage(
        softSprite,
        x - softSize / 2,
        y - softSize / 2,
        softSize,
        softSize,
      );
    }

    context.globalAlpha = star.alpha * alpha * twinkle;
    context.beginPath();
    context.arc(x, y, star.size, 0, Math.PI * 2);
    context.fillStyle = colors.fg;
    context.fill();
  });
  context.globalAlpha = 1;
};

const drawMeteors = (
  context: CanvasRenderingContext2D,
  scene: IntroScene,
  elapsed: number,
  colors: IntroColors,
  profile: IntroProfile,
  quality: IntroQuality,
): void => {
  if (!profile.meteor || quality !== 'full') return;
  scene.meteors.forEach((meteor: IntroMeteor) => {
    const local = elapsed - meteor.delay;
    if (local < 0 || local > meteor.duration) return;
    const progress = clamp01(local / meteor.duration);
    const headX = meteor.x + Math.cos(meteor.angle) * meteor.length * progress;
    const headY = meteor.y + Math.sin(meteor.angle) * meteor.length * progress;
    const tailLength = meteor.length * 0.24;
    const tailX = headX - Math.cos(meteor.angle) * tailLength;
    const tailY = headY - Math.sin(meteor.angle) * tailLength;
    context.globalAlpha = (1 - progress) * meteor.alpha;
    context.strokeStyle = colors.fg;
    context.lineWidth = meteor.width;
    context.beginPath();
    context.moveTo(tailX, tailY);
    context.lineTo(headX, headY);
    context.stroke();
    context.globalAlpha = (1 - progress) * meteor.alpha * 0.9;
    context.beginPath();
    context.arc(headX, headY, 1.4, 0, Math.PI * 2);
    context.fillStyle = colors.fg;
    context.fill();
  });
  context.globalAlpha = 1;
};

const drawCentralAwakening = (
  context: CanvasRenderingContext2D,
  scene: IntroScene,
  elapsed: number,
  colors: IntroColors,
  glow: HTMLCanvasElement | null,
): void => {
  if (elapsed >= INTRO_TIMINGS.start) return;
  const fade = clamp01(elapsed / 240);
  const breathe = 1 + Math.sin(elapsed * 0.009) * 0.16;
  const radius = (1.2 + fade * 1.2) * breathe;
  const halo = 18 * breathe;
  if (glow) {
    context.globalAlpha = fade * 0.75;
    context.drawImage(glow, scene.centerX - halo, scene.centerY - halo, halo * 2, halo * 2);
  }
  context.globalAlpha = fade * 0.86;
  context.beginPath();
  context.arc(scene.centerX, scene.centerY, radius, 0, Math.PI * 2);
  context.fillStyle = colors.star;
  context.fill();
  if (elapsed >= 640) {
    const ringProgress = clamp01((elapsed - 640) / 160);
    context.globalAlpha = (1 - ringProgress) * 0.55;
    context.beginPath();
    context.arc(scene.centerX, scene.centerY, 4 + ringProgress * 6, 0, Math.PI * 2);
    context.strokeStyle = colors.accentSoft;
    context.lineWidth = 1.5;
    context.stroke();
  }
  context.globalAlpha = 1;
};

const drawMainStar = (
  context: CanvasRenderingContext2D,
  scene: IntroScene,
  elapsed: number,
  colors: IntroColors,
  profile: IntroProfile,
  glow: HTMLCanvasElement | null,
  raySprite: HTMLCanvasElement,
  pointer: { x: number; y: number },
  hover: number,
  enterProgress: number,
  staticMode: boolean,
): void => {
  if (elapsed < 4200) return;
  const appear = clamp01((elapsed - 4200) / 500);
  const sinceArm = Math.max(0, elapsed - INTRO_TIMINGS.armedAt);
  const period = elapsed >= INTRO_TIMINGS.armedAt ? 2_400 : 3_200;
  const breathe = staticMode
    ? 1
    : 1 + Math.sin((sinceArm / period) * Math.PI * 2) * 0.045;
  const hoverScale = profile.pointerFollow ? 1 + hover * 0.08 : 1;
  const burstScale = 1 + easeOutQuint(enterProgress) * 4.5;
  const scale = (0.6 + appear * 0.4) * breathe * hoverScale * burstScale;
  const alpha = appear * (1 - clamp01((enterProgress - 0.55) / 0.45));
  const glowX = scene.centerX + (profile.pointerFollow ? pointer.x * 0.35 : 0);
  const glowY = scene.centerY + (profile.pointerFollow ? pointer.y * 0.35 : 0);

  context.save();
  context.globalCompositeOperation = profile.glow ? 'lighter' : 'source-over';
  if (glow) {
    const halo = 64 * scale * (1 + enterProgress * 4);
    context.globalAlpha = alpha * (0.74 + hover * 0.12);
    context.drawImage(glow, glowX - halo, glowY - halo, halo * 2, halo * 2);
  }
  if (profile.glow) {
    const raySize = 92 * scale * (1 + hover * 0.1);
    context.globalAlpha = alpha * 0.9;
    context.drawImage(
      raySprite,
      scene.centerX - raySize / 2,
      scene.centerY - raySize / 2,
      raySize,
      raySize,
    );
  }
  const core = 3.4 * scale * (1 + hover * 0.08);
  context.globalAlpha = alpha;
  context.fillStyle = '#fff8ea';
  context.beginPath();
  context.arc(scene.centerX, scene.centerY, Math.max(0.5, core), 0, Math.PI * 2);
  context.fill();

  if (enterProgress > 0) {
    for (let index = 0; index < 24; index += 1) {
      const angle = (Math.PI * 2 * index) / 24 + 0.2;
      const distance = enterProgress * (30 + (index % 7) * 14);
      context.globalAlpha = (1 - enterProgress) * 0.8;
      context.beginPath();
      context.arc(
        scene.centerX + Math.cos(angle) * distance,
        scene.centerY + Math.sin(angle) * distance,
        1.3,
        0,
        Math.PI * 2,
      );
      context.fillStyle = index % 3 === 0 ? colors.accent : colors.fg;
      context.fill();
    }
  }
  context.restore();
  context.globalAlpha = 1;
};

export const createIntroRenderer = (
  canvas: HTMLCanvasElement,
  options: IntroRendererOptions,
): IntroRenderer => {
  const context = canvas.getContext('2d');
  if (!context) {
    throw new Error('intro canvas 2d context unavailable');
  }
  const { profile } = options;
  const colors = readColors();
  let scene = createIntroScene(1, 1, profile, options.getStarLabel);
  let dpr = 1;
  let frame = 0;
  let raf = 0;
  let destroyed = false;
  let enteringElapsed: number | null = null;
  let staticMode = profile.motionDisabled;
  let quality: IntroQuality = 'full';
  let qualityScale = 1;
  let qualityStep = 0;
  let sampleStart = 0;
  let sampleFrames = 0;
  let lowStreak = 0;
  let lowConfirmed = false;
  let staticTransitionAt: number | null = null;
  let staticFallbackTimer: number | null = null;
  let noFrameTimer: number | null = null;
  let lastNow = 0;
  let hoverTarget = 0;
  let hoverCurrent = 0;
  const pointerTarget = { x: 0, y: 0 };
  const pointerCurrent = { x: 0, y: 0 };
  const glowSprite = profile.glow ? makeGlow(colors.accentSoft, 128) : null;
  const raySprite = makeRaySprite(colors.star);
  const softSprite = makeSoftSprite(colors.fg);

  const resize = (): void => {
    const width = Math.max(1, canvas.clientWidth || window.innerWidth);
    const height = Math.max(1, canvas.clientHeight || window.innerHeight);
    const backingLimit = Math.sqrt(INTRO_MAX_DPR_BACKING_PIXELS / (width * height));
    const baseDpr = Math.max(
      0.75,
      Math.min(window.devicePixelRatio || 1, profile.dprCap, backingLimit),
    );
    dpr = Math.max(0.6, baseDpr * qualityScale);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    scene = createIntroScene(width, height, profile, options.getStarLabel);
  };

  const updatePointer = (now: number): void => {
    const rawDelta = lastNow === 0 ? 0 : (now - lastNow) / 1_000;
    const delta = Math.min(Math.max(0, rawDelta), 0.1);
    lastNow = now;
    if (delta === 0) return;
    const pointerAlpha = 1 - Math.exp(-(-Math.log(0.88) * 60) * delta);
    const hoverAlpha = 1 - Math.exp(-(-Math.log(0.86) * 60) * delta);
    pointerCurrent.x += (pointerTarget.x - pointerCurrent.x) * pointerAlpha;
    pointerCurrent.y += (pointerTarget.y - pointerCurrent.y) * pointerAlpha;
    hoverCurrent += (hoverTarget - hoverCurrent) * hoverAlpha;
  };

  const draw = (elapsed: number, now: number): void => {
    frame += 1;
    canvas.dataset.introFrame = String(frame);
    options.onFrame?.(frame, elapsed);
    updatePointer(now);
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    context.clearRect(0, 0, scene.width, scene.height);

    drawSky(
      context,
      scene,
      elapsed,
      colors,
      profile,
      quality,
      pointerCurrent,
      softSprite,
    );
    drawMeteors(context, scene, elapsed, colors, profile, quality);
    drawDust(context, scene, elapsed, colors, quality);
    drawCentralAwakening(context, scene, elapsed, colors, glowSprite);
    drawConstellation(
      context,
      scene,
      elapsed,
      colors,
      raySprite,
      pointerCurrent,
      profile.parallax && quality === 'full',
    );
    drawMainStar(
      context,
      scene,
      elapsed,
      colors,
      profile,
      glowSprite,
      raySprite,
      pointerCurrent,
      hoverCurrent,
      enteringElapsed === null
        ? 0
        : clamp01((elapsed - enteringElapsed) / INTRO_TIMINGS.burst),
      staticMode,
    );
  };

  const qualitySteps = [
    { scale: 1, quality: 'full' },
    { scale: 0.75, quality: 'full' },
    { scale: 0.5, quality: 'full' },
    { scale: 0.5, quality: 'low' },
    { scale: 0.5, quality: 'lowest' },
  ] as const satisfies readonly { scale: number; quality: IntroQuality }[];

  const applyNextQualityStep = (): void => {
    if (qualityStep >= qualitySteps.length - 1) return;
    qualityStep += 1;
    const next = qualitySteps[qualityStep];
    qualityScale = next.scale;
    quality = next.quality;
    options.onScale?.(qualityScale);
    options.onQuality?.(quality);
    resize();
    draw(options.getElapsed(), performance.now());
  };

  const shouldStopForLowFps = (now: number, elapsed: number): boolean => {
    if (profile.motionDisabled || staticMode || document.hidden) return false;
    if (enteringElapsed !== null) return false;
    if (elapsed >= INTRO_TIMINGS.armedAt) return false;
    if (elapsed < INTRO_DRS_MIN_ELAPSED_MS) return false;
    if (sampleStart === 0) {
      sampleStart = now;
      sampleFrames = 0;
      return false;
    }
    sampleFrames += 1;
    const elapsedMs = now - sampleStart;
    if (elapsedMs < INTRO_DRS_WINDOW_MS) return false;
    const fps = (sampleFrames * 1_000) / elapsedMs;
    sampleStart = now;
    sampleFrames = 0;

    // 完全无帧级低帧才允许切断播放；普通低帧只降质。
    if (fps < INTRO_FPS_STATIC) return true;

    if (fps < INTRO_FPS_DEGRADE) {
      if (lowConfirmed) {
        applyNextQualityStep();
        return false;
      }
      lowStreak += 1;
      if (lowStreak >= INTRO_DRS_LOW_STREAK) {
        lowStreak = 0;
        lowConfirmed = true;
        applyNextQualityStep();
      }
      return false;
    }

    lowStreak = 0;
    return false;
  };

  const beginStaticFade = (now: number): void => {
    if (destroyed || staticMode || staticTransitionAt !== null) return;
    staticTransitionAt = now;
    raf = requestAnimationFrame(loop);
    if (staticFallbackTimer === null) {
      staticFallbackTimer = window.setTimeout(() => {
        staticFallbackTimer = null;
        if (destroyed || staticMode || staticTransitionAt === null) return;
        staticMode = true;
        options.onStatic?.();
        draw(INTRO_TIMINGS.armedAt, performance.now());
      }, INTRO_STATIC_FADE_MS + 50);
    }
  };

  const loop = (now: number): void => {
    if (destroyed) return;
    const elapsed = options.getElapsed();

    if (staticTransitionAt !== null) {
      const fade = clamp01((now - staticTransitionAt) / INTRO_STATIC_FADE_MS);
      draw(elapsed, now);
      context.save();
      context.globalAlpha = fade;
      context.fillStyle = colors.bg;
      context.fillRect(0, 0, scene.width, scene.height);
      context.restore();
      if (fade >= 1) {
        staticMode = true;
        if (staticFallbackTimer !== null) {
          window.clearTimeout(staticFallbackTimer);
          staticFallbackTimer = null;
        }
        options.onStatic?.();
        draw(INTRO_TIMINGS.armedAt, now);
        return;
      }
      raf = requestAnimationFrame(loop);
      return;
    }

    draw(elapsed, now);
    if (shouldStopForLowFps(now, elapsed)) {
      beginStaticFade(now);
      return;
    }
    raf = requestAnimationFrame(loop);
  };

  const start = (): void => {
    resize();
    lastNow = performance.now();
    if (profile.motionDisabled) {
      draw(INTRO_TIMINGS.armedAt, performance.now());
      return;
    }
    raf = requestAnimationFrame(loop);
    noFrameTimer = window.setTimeout(() => {
      noFrameTimer = null;
      if (destroyed || staticMode || frame > 0 || options.getElapsed() >= INTRO_TIMINGS.armedAt) {
        return;
      }
      beginStaticFade(performance.now());
    }, INTRO_NO_FRAME_TIMEOUT_MS);
  };

  const enter = (): void => {
    if (enteringElapsed !== null) return;
    enteringElapsed = options.getElapsed();
  };

  const destroy = (): void => {
    destroyed = true;
    cancelAnimationFrame(raf);
    if (staticFallbackTimer !== null) window.clearTimeout(staticFallbackTimer);
    if (noFrameTimer !== null) window.clearTimeout(noFrameTimer);
  };

  const setPointer = (event: PointerEvent): void => {
    if (!profile.parallax && !profile.pointerFollow) return;
    const rect = canvas.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;
    const distance = Math.hypot(event.clientX - centerX, event.clientY - centerY);
    hoverTarget = profile.pointerFollow && distance < 120 ? 1 - distance / 120 : 0;
    if (profile.parallax) {
      pointerTarget.x = Math.max(
        -INTRO_PARALLAX_MAX,
        Math.min(INTRO_PARALLAX_MAX, ((event.clientX - centerX) / rect.width) * 20),
      );
      pointerTarget.y = Math.max(
        -INTRO_PARALLAX_MAX,
        Math.min(INTRO_PARALLAX_MAX, ((event.clientY - centerY) / rect.height) * 20),
      );
    }
  };

  const resetPointer = (): void => {
    hoverTarget = 0;
    pointerTarget.x = 0;
    pointerTarget.y = 0;
  };

  const onResize = (): void => {
    resize();
    if (staticMode || profile.motionDisabled) {
      draw(INTRO_TIMINGS.armedAt, performance.now());
      return;
    }
    draw(options.getElapsed(), performance.now());
  };

  const onPointerOut = (event: PointerEvent): void => {
    if (event.relatedTarget === null) resetPointer();
  };

  const onVisibility = (): void => {
    sampleStart = 0;
    sampleFrames = 0;
    lastNow = performance.now();
    if (!document.hidden) lowStreak = 0;
  };

  window.addEventListener('resize', onResize);
  window.addEventListener('pointermove', setPointer, { passive: true });
  window.addEventListener('pointerout', onPointerOut, { passive: true });
  window.addEventListener('blur', resetPointer);
  document.addEventListener('visibilitychange', onVisibility);

  const destroyWithListeners = (): void => {
    destroy();
    window.removeEventListener('resize', onResize);
    window.removeEventListener('pointermove', setPointer);
    window.removeEventListener('pointerout', onPointerOut);
    window.removeEventListener('blur', resetPointer);
    document.removeEventListener('visibilitychange', onVisibility);
  };

  return { start, enter, destroy: destroyWithListeners };
};
