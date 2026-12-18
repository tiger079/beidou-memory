import { INTRO_METEOR_TIMES, type IntroProfile } from './intro-config';

export interface IntroStar {
  id: string;
  label: string;
  x: number;
  y: number;
  radius: number;
  brightness: number;
  labelX: number;
  labelY: number;
}

export interface IntroDust {
  angle: number;
  startRadius: number;
  targetX: number;
  targetY: number;
  size: number;
  alpha: number;
  phase: number;
  twinkle: number;
}

export type IntroSkyLayer = 'far' | 'mid' | 'near';

export interface IntroSkyStar {
  x: number;
  y: number;
  size: number;
  alpha: number;
  phase: number;
  layer: IntroSkyLayer;
}

export interface IntroMeteor {
  x: number;
  y: number;
  angle: number;
  length: number;
  delay: number;
  duration: number;
  alpha: number;
  width: number;
}

export interface IntroScene {
  stars: IntroStar[];
  links: [number, number][];
  dust: IntroDust[];
  sky: IntroSkyStar[];
  meteors: IntroMeteor[];
  centerX: number;
  centerY: number;
  width: number;
  height: number;
}

const STAR_LAYOUT: { id: string; labelKey: string; x: number; y: number; radius: number }[] = [
  { id: 'tianshu', labelKey: 'stars.tianshu', x: 0.18, y: 0.36, radius: 2.8 },
  { id: 'tianxuan', labelKey: 'stars.tianxuan', x: 0.16, y: 0.62, radius: 2.4 },
  { id: 'tianji', labelKey: 'stars.tianji', x: 0.38, y: 0.7, radius: 2.4 },
  { id: 'tianquan', labelKey: 'stars.tianquan', x: 0.44, y: 0.42, radius: 2 },
  { id: 'yuheng', labelKey: 'stars.yuheng', x: 0.62, y: 0.5, radius: 2.6 },
  { id: 'kaiyang', labelKey: 'stars.kaiyang', x: 0.78, y: 0.62, radius: 2.5 },
  { id: 'yaoguang', labelKey: 'stars.yaoguang', x: 0.9, y: 0.8, radius: 2.7 },
];

const SKY_LAYER_SPECS: Record<
  IntroSkyLayer,
  { share: number; size: [number, number]; alpha: [number, number] }
> = {
  far: { share: 0.46, size: [0.35, 0.8], alpha: [0.1, 0.28] },
  mid: { share: 0.34, size: [0.7, 1.45], alpha: [0.18, 0.44] },
  near: { share: 0.2, size: [1.3, 2.5], alpha: [0.32, 0.68] },
};

const mulberry32 = (seed: number): (() => number) => {
  let value = seed >>> 0;
  return (): number => {
    value = (value + 0x6d2b79f5) >>> 0;
    let next = Math.imul(value ^ (value >>> 15), 1 | value);
    next = (next + Math.imul(next ^ (next >>> 7), 61 | next)) ^ next;
    return ((next ^ (next >>> 14)) >>> 0) / 4_294_967_296;
  };
};

const constellationWidth = (width: number): number =>
  width < 480 ? width * 0.86 : Math.min(width * 0.56, 780);

const constellationHeight = (height: number, width: number): number =>
  width < 480 ? Math.min(height * 0.42, 340) : Math.min(height * 0.36, 320);

const buildSky = (
  width: number,
  height: number,
  particles: number,
  random: () => number,
): IntroSkyStar[] => {
  const sky: IntroSkyStar[] = [];
  const layers: IntroSkyLayer[] = ['far', 'mid', 'near'];
  layers.forEach((layer: IntroSkyLayer) => {
    const spec = SKY_LAYER_SPECS[layer];
    const count = Math.round(particles * spec.share);
    for (let index = 0; index < count; index += 1) {
      let x = random();
      let y = random();
      let attempts = 0;
      while (
        Math.hypot((x - 0.5) * width, (y - 0.5) * height) < 120
        && attempts < 8
      ) {
        x = random();
        y = random();
        attempts += 1;
      }
      sky.push({
        x,
        y,
        size: spec.size[0] + random() * (spec.size[1] - spec.size[0]),
        alpha: spec.alpha[0] + random() * (spec.alpha[1] - spec.alpha[0]),
        phase: random() * Math.PI * 2,
        layer,
      });
    }
  });
  return sky;
};

const buildMeteors = (
  width: number,
  height: number,
  enabled: boolean,
): IntroMeteor[] => {
  if (!enabled) return [];
  return [
    {
      x: width * 0.94,
      y: height * 0.12,
      angle: Math.PI * 0.8,
      length: Math.min(190, width * 0.18),
      delay: INTRO_METEOR_TIMES[0],
      duration: 900,
      alpha: 0.62,
      width: 1.1,
    },
    {
      x: width * 0.08,
      y: height * 0.26,
      angle: Math.PI * 0.16,
      length: Math.min(150, width * 0.14),
      delay: INTRO_METEOR_TIMES[1],
      duration: 760,
      alpha: 0.5,
      width: 0.9,
    },
  ];
};

export const createIntroScene = (
  width: number,
  height: number,
  profile: IntroProfile,
  resolveLabel: (labelKey: string) => string,
): IntroScene => {
  const centerX = width / 2;
  const centerY = height / 2;
  const layoutWidth = constellationWidth(width);
  const layoutHeight = constellationHeight(height, width);
  const random = mulberry32(0x0b1d0);
  const small = width < 480;
  const maxRadius = Math.max(...STAR_LAYOUT.map((star) => star.radius));

  const stars: IntroStar[] = STAR_LAYOUT.map((star, index) => {
    const x = centerX + (star.x - 0.54) * layoutWidth;
    const y = centerY + (star.y - 0.55) * layoutHeight;
    const outward = star.x < 0.54 ? -1 : 1;
    const alternate = small ? (index % 2 === 0 ? -1 : 1) : 0;
    return {
      id: star.id,
      label: resolveLabel(star.labelKey),
      x,
      y,
      radius: star.radius,
      brightness: star.radius / maxRadius,
      labelX: x + outward * 18,
      labelY: y + alternate * 14,
    };
  });

  const dust: IntroDust[] = Array.from({ length: profile.dust }, (_, index) => {
    const target = stars[index % stars.length];
    return {
      angle: random() * Math.PI * 2,
      startRadius: 10 + random() * 40,
      targetX: target.x + (random() - 0.5) * 20,
      targetY: target.y + (random() - 0.5) * 20,
      size: 0.55 + random() * 1.3,
      alpha: 0.12 + random() * 0.43,
      phase: random() * Math.PI * 2,
      twinkle: 0.07 + random() * 0.18,
    };
  });

  return {
    stars,
    links: [
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 0],
      [3, 4],
      [4, 5],
      [5, 6],
    ],
    dust,
    sky: buildSky(width, height, profile.particles, random),
    meteors: buildMeteors(width, height, profile.meteor),
    centerX,
    centerY,
    width,
    height,
  };
};
