import { useEffect, useRef } from 'react';
import type * as ThreeNS from 'three';

import { logger } from '@/shims/toolkit';

import {
  DIPPER_LINKS,
  DIPPER_POINTS,
  DIPPER_Z,
  MAIN_STAR,
  type DipperPoint,
} from '../heroDipper';

interface HeroStarfieldProps {
  className?: string;
  onReady?: () => void;
  onFailure?: () => void;
}

interface HeroStarfieldCallbacks {
  onReady?: () => void;
  onFailure?: () => void;
}

interface CallbackRef {
  current: HeroStarfieldCallbacks;
}

interface StarPalette {
  fg: string;
  accent: string;
  accentSoft: string;
}

interface StarLayer {
  count: number;
  depthMin: number;
  depthMax: number;
  sizeMin: number;
  sizeMax: number;
  brightness: number;
}

type ThreeModule = typeof import('three');

const CAMERA_Z = 6;
const CAMERA_FOV = 50;
const MAX_DRAWING_PIXELS = 2_800_000;

const RITUAL = {
  end: 2.6,
  fadeEnd: 0.45,
  convergeStart: 0.25,
  convergeEnd: 1.45,
  linkStart: 1.15,
  linkEnd: 2.05,
  igniteStart: 1.85,
  igniteEnd: 2.3,
  flashAt: 2.15,
  flashSpan: 0.4,
  camStart: 8.4,
  camMoveStart: 0.3,
  camMoveEnd: 2.25,
  yawMax: 0.52,
  yawStart: 0.9,
  yawEnd: 2.45,
} as const;

const STAR_LAYERS: StarLayer[] = [
  {
    count: 78,
    depthMin: 3.2,
    depthMax: 5.2,
    sizeMin: 1.05,
    sizeMax: 1.95,
    brightness: 1,
  },
  {
    count: 150,
    depthMin: 5.2,
    depthMax: 9.5,
    sizeMin: 0.5,
    sizeMax: 1.08,
    brightness: 0.76,
  },
  {
    count: 240,
    depthMin: 9.5,
    depthMax: 16,
    sizeMin: 0.24,
    sizeMax: 0.58,
    brightness: 0.5,
  },
];

function smoothstep(edge0: number, edge1: number, value: number): number {
  if (edge1 <= edge0) return value >= edge1 ? 1 : 0;
  const progress = Math.min(1, Math.max(0, (value - edge0) / (edge1 - edge0)));
  return progress * progress * (3 - 2 * progress);
}

function mulberry32(seed: number): () => number {
  let value = seed >>> 0;
  return (): number => {
    value = (value + 0x6d2b79f5) >>> 0;
    let next = value;
    next = Math.imul(next ^ (next >>> 15), next | 1);
    next ^= next + Math.imul(next ^ (next >>> 7), next | 61);
    return ((next ^ (next >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function createStarGeometry(
  THREE: ThreeModule,
  palette: StarPalette,
): ThreeNS.BufferGeometry {
  const random = mulberry32(0x0b1d0);
  const total = STAR_LAYERS.reduce(
    (sum: number, layer: StarLayer) => sum + layer.count,
    0,
  );
  const positions = new Float32Array(total * 3);
  const starts = new Float32Array(total * 3);
  const colors = new Float32Array(total * 3);
  const sizes = new Float32Array(total);
  const phases = new Float32Array(total);
  const delays = new Float32Array(total);
  const brightness = new Float32Array(total);

  const cool = new THREE.Color(palette.fg);
  const soft = new THREE.Color(palette.accentSoft);
  const warm = new THREE.Color(palette.accent);
  const halfFov = Math.tan((CAMERA_FOV * Math.PI) / 360);

  let index = 0;
  STAR_LAYERS.forEach((layer: StarLayer) => {
    for (let offset = 0; offset < layer.count; offset += 1) {
      const depth =
        layer.depthMin + (layer.depthMax - layer.depthMin) * random();
      const halfHeight = halfFov * depth * 1.16;
      const halfWidth = halfHeight * 1.72;
      const x = (random() * 2 - 1) * halfWidth;
      const y = (random() * 2 - 1) * halfHeight;
      const z = CAMERA_Z - depth;
      positions[index * 3] = x;
      positions[index * 3 + 1] = y;
      positions[index * 3 + 2] = z;

      const spread = 1.75 + 1.35 * random();
      const angle = random() * Math.PI * 2;
      const lift = 0.35 + 0.85 * random();
      starts[index * 3] = x * spread + Math.cos(angle) * 0.9;
      starts[index * 3 + 1] = y * spread + Math.sin(angle) * 0.9;
      starts[index * 3 + 2] = z + lift * 1.8;

      const pick = random();
      const color = pick < 0.05 ? warm : pick < 0.17 ? soft : cool;
      colors[index * 3] = color.r;
      colors[index * 3 + 1] = color.g;
      colors[index * 3 + 2] = color.b;

      sizes[index] = layer.sizeMin + (layer.sizeMax - layer.sizeMin) * random();
      phases[index] = random() * Math.PI * 2;
      delays[index] = random() * 0.36;
      brightness[index] = layer.brightness * (0.76 + 0.24 * random());
      index += 1;
    }
  });

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('aStart', new THREE.BufferAttribute(starts, 3));
  geometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  geometry.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
  geometry.setAttribute('aDelay', new THREE.BufferAttribute(delays, 1));
  geometry.setAttribute(
    'aBrightness',
    new THREE.BufferAttribute(brightness, 1),
  );
  return geometry;
}

function createStarMaterial(THREE: ThreeModule): ThreeNS.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: 1 },
      uTwinkle: { value: 1 },
      uIntro: { value: 0 },
      uConverge: { value: 0 },
      uOpacity: { value: 1 },
    },
    vertexShader: `
      uniform float uTime;
      uniform float uPixelRatio;
      uniform float uTwinkle;
      uniform float uIntro;
      uniform float uConverge;

      attribute vec3 aColor;
      attribute vec3 aStart;
      attribute float aSize;
      attribute float aPhase;
      attribute float aDelay;
      attribute float aBrightness;

      varying vec3 vColor;
      varying float vAlpha;

      void main() {
        float local = clamp(
          (uConverge - aDelay) / max(0.0001, 1.0 - aDelay),
          0.0,
          1.0
        );
        float eased = local * local * (3.0 - 2.0 * local);
        vec3 merged = mix(aStart, position, eased);
        vec4 mvPosition = modelViewMatrix * vec4(merged, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        float depth = max(0.8, -mvPosition.z);
        gl_PointSize = max(
          1.0,
          aSize * uPixelRatio * (20.0 / depth) * (0.72 + 0.28 * eased)
        );
        float depthShade = 0.34 + 0.66 * smoothstep(17.0, 3.2, depth);
        float twinkleSpeed = 0.55 + aPhase * 0.14;
        float twinkleWave =
          0.62 + 0.38 * sin(uTime * twinkleSpeed + aPhase * 2.3);
        float twinkle = mix(1.0, twinkleWave, uTwinkle);
        vColor = aColor;
        vAlpha = aBrightness * depthShade * twinkle * uIntro * mix(0.22, 1.0, eased);
      }
    `,
    fragmentShader: `
      uniform float uOpacity;

      varying vec3 vColor;
      varying float vAlpha;

      void main() {
        vec2 centered = gl_PointCoord - vec2(0.5);
        float distanceToCenter = length(centered);
        if (distanceToCenter > 0.5) discard;
        float core = smoothstep(0.5, 0.0, distanceToCenter);
        float halo = smoothstep(0.5, 0.14, distanceToCenter) * 0.42;
        float alpha = (core * 0.9 + halo) * vAlpha * uOpacity;
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(vColor, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

function createDipperPointsGeometry(
  THREE: ThreeModule,
): ThreeNS.BufferGeometry {
  const total = DIPPER_POINTS.length;
  const positions = new Float32Array(total * 3);
  const orders = new Float32Array(total);
  const sizes = new Float32Array(total);
  DIPPER_POINTS.forEach((point: DipperPoint, index: number) => {
    positions[index * 3] = point.x;
    positions[index * 3 + 1] = point.y;
    positions[index * 3 + 2] = DIPPER_Z;
    orders[index] = index / (total - 1);
    sizes[index] = index === 3 || index === 4 ? 4.2 : 3.4;
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('aOrder', new THREE.BufferAttribute(orders, 1));
  geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  return geometry;
}

function createDipperPointsMaterial(
  THREE: ThreeModule,
  color: string,
): ThreeNS.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uPixelRatio: { value: 1 },
      uLink: { value: 0 },
      uIntro: { value: 0 },
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(color) },
    },
    vertexShader: `
      uniform float uPixelRatio;
      uniform float uLink;
      uniform float uIntro;
      uniform float uTime;

      attribute float aOrder;
      attribute float aSize;

      varying float vAlpha;

      void main() {
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        float depth = max(0.8, -mvPosition.z);
        float lit = smoothstep(aOrder - 0.05, aOrder + 0.05, uLink);
        float flutter = 0.9 + 0.1 * sin(uTime * 1.6 + aOrder * 11.0);
        gl_PointSize = max(
          1.0,
          aSize * uPixelRatio * (20.0 / depth) * (0.55 + 0.45 * lit)
        );
        vAlpha = lit * flutter * uIntro;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;

      varying float vAlpha;

      void main() {
        vec2 centered = gl_PointCoord - vec2(0.5);
        float d = length(centered);
        if (d > 0.5) discard;
        float core = smoothstep(0.5, 0.03, d);
        float halo = smoothstep(0.5, 0.0, d) * 0.45;
        float alpha = (core * 0.95 + halo) * vAlpha;
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(uColor, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

function createDipperLineGeometry(
  THREE: ThreeModule,
): ThreeNS.BufferGeometry {
  const segmentCount = DIPPER_LINKS.length;
  const positions = new Float32Array(segmentCount * 6);
  const progress = new Float32Array(segmentCount * 2);
  DIPPER_LINKS.forEach((link: [number, number], index: number) => {
    const from = DIPPER_POINTS[link[0]];
    const to = DIPPER_POINTS[link[1]];
    positions[index * 6] = from.x;
    positions[index * 6 + 1] = from.y;
    positions[index * 6 + 2] = DIPPER_Z;
    positions[index * 6 + 3] = to.x;
    positions[index * 6 + 4] = to.y;
    positions[index * 6 + 5] = DIPPER_Z;
    progress[index * 2] = index / segmentCount;
    progress[index * 2 + 1] = (index + 1) / segmentCount;
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('aProgress', new THREE.BufferAttribute(progress, 1));
  return geometry;
}

function createDipperLineMaterial(
  THREE: ThreeModule,
  color: string,
): ThreeNS.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uLink: { value: 0 },
      uIntro: { value: 0 },
      uColor: { value: new THREE.Color(color) },
    },
    vertexShader: `
      attribute float aProgress;

      varying float vProgress;

      void main() {
        vProgress = aProgress;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uLink;
      uniform float uIntro;
      uniform vec3 uColor;

      varying float vProgress;

      void main() {
        if (vProgress > uLink) discard;
        float head = smoothstep(uLink - 0.16, uLink, vProgress);
        float alpha = (0.36 + 0.64 * head) * uIntro;
        gl_FragColor = vec4(uColor, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

function createMainStarMaterial(
  THREE: ThreeModule,
  color: string,
): ThreeNS.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uPixelRatio: { value: 1 },
      uIgnite: { value: 0 },
      uFlash: { value: 0 },
      uColor: { value: new THREE.Color(color) },
    },
    vertexShader: `
      uniform float uPixelRatio;
      uniform float uIgnite;
      uniform float uFlash;

      void main() {
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        float depth = max(0.8, -mvPosition.z);
        float scale = 0.45 + 0.55 * uIgnite + 0.9 * uFlash;
        gl_PointSize = max(1.0, 26.0 * uPixelRatio * (20.0 / depth) * scale);
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uIgnite;

      void main() {
        vec2 offset = gl_PointCoord - vec2(0.5);
        float d = length(offset);
        if (d > 0.5) discard;
        float halo = smoothstep(0.5, 0.0, d);
        float core = smoothstep(0.18, 0.0, d);
        float rays =
          (max(0.0, 1.0 - abs(offset.y) * 32.0) +
            max(0.0, 1.0 - abs(offset.x) * 32.0)) *
          smoothstep(0.5, 0.06, d);
        float alpha = (core + halo * 0.22 + rays * 0.3) * uIgnite;
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(uColor, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

function getPixelRatio(width: number, height: number): number {
  const cap = Math.min(window.devicePixelRatio || 1, 1.5);
  const areaCap = Math.sqrt(
    MAX_DRAWING_PIXELS / Math.max(width * height, 1),
  );
  return Math.max(0.75, Math.min(cap, areaCap));
}

function readPalette(): StarPalette | null {
  const styles = getComputedStyle(document.documentElement);
  const token = (name: string): string =>
    styles.getPropertyValue(name).trim();
  const fg = token('--bd-fg');
  const accent = token('--bd-accent');
  const accentSoft = token('--bd-accent-soft');
  if (!fg || !accent || !accentSoft) return null;
  return { fg, accent, accentSoft };
}

function setupStarfield(
  THREE: ThreeModule,
  container: HTMLDivElement,
  palette: StarPalette,
  callbacks: CallbackRef,
): () => void {
  const renderer = new THREE.WebGLRenderer({
    alpha: true,
    antialias: false,
    powerPreference: 'high-performance',
  });
  const canvas = renderer.domElement;
  canvas.className = 'absolute inset-0 h-full w-full';
  container.appendChild(canvas);

  const metrics =
    container.closest<HTMLElement>('[data-three-active="hero"]') ??
    container;
  metrics.dataset.quality = 'full';
  metrics.dataset.fps = '0';
  metrics.dataset.drawCalls = '0';

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(CAMERA_FOV, 1, 0.1, 100);
  camera.position.set(0, 0, CAMERA_Z);

  const geometry = createStarGeometry(THREE, palette);
  const material = createStarMaterial(THREE);
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  scene.add(points);

  const dipperGeometry = createDipperPointsGeometry(THREE);
  const dipperMaterial = createDipperPointsMaterial(THREE, palette.accentSoft);
  const dipper = new THREE.Points(dipperGeometry, dipperMaterial);
  dipper.frustumCulled = false;
  scene.add(dipper);

  const lineGeometry = createDipperLineGeometry(THREE);
  const lineMaterial = createDipperLineMaterial(THREE, palette.accentSoft);
  const dipperLines = new THREE.LineSegments(lineGeometry, lineMaterial);
  dipperLines.frustumCulled = false;
  scene.add(dipperLines);

  const mainGeometry = new THREE.BufferGeometry();
  mainGeometry.setAttribute(
    'position',
    new THREE.BufferAttribute(
      new Float32Array([MAIN_STAR.x, MAIN_STAR.y, MAIN_STAR.z]),
      3,
    ),
  );
  const mainMaterial = createMainStarMaterial(THREE, palette.accent);
  const mainStar = new THREE.Points(mainGeometry, mainMaterial);
  mainStar.frustumCulled = false;
  scene.add(mainStar);

  const timer = new THREE.Timer();
  timer.connect(document);

  const pointerTarget = { x: 0, y: 0 };
  const pointerCurrent = { x: 0, y: 0 };
  const prefersReduced = window.matchMedia(
    '(prefers-reduced-motion: reduce)',
  ).matches;

  let accumulated = 0;
  let running = false;
  let stopped = false;
  let isVisible = true;
  let announced = false;
  let settled = false;
  let metricsClock = 0;
  const frameTimes: number[] = [];
  let visibilityObserver: IntersectionObserver | null = null;
  let resizeObserver: ResizeObserver | null = null;

  const resize = (): void => {
    const width = Math.max(1, container.clientWidth || window.innerWidth);
    const height = Math.max(1, container.clientHeight || window.innerHeight);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(getPixelRatio(width, height));
    renderer.setSize(width, height, false);
    const pixelRatio = renderer.getPixelRatio();
    material.uniforms.uPixelRatio.value = pixelRatio;
    dipperMaterial.uniforms.uPixelRatio.value = pixelRatio;
    mainMaterial.uniforms.uPixelRatio.value = pixelRatio;
  };

  const handlePointerMove = (event: PointerEvent): void => {
    if (event.pointerType === 'touch') return;
    pointerTarget.x = Math.max(
      -1,
      Math.min(1, (event.clientX / window.innerWidth) * 2 - 1),
    );
    pointerTarget.y = Math.max(
      -1,
      Math.min(1, (event.clientY / window.innerHeight) * 2 - 1),
    );
  };

  const resetPointer = (): void => {
    pointerTarget.x = 0;
    pointerTarget.y = 0;
  };

  const applyRitual = (time: number): void => {
    const intro = smoothstep(0, RITUAL.fadeEnd, time);
    const converge = smoothstep(
      RITUAL.convergeStart,
      RITUAL.convergeEnd,
      time,
    );
    const link = smoothstep(RITUAL.linkStart, RITUAL.linkEnd, time);
    const ignite = smoothstep(RITUAL.igniteStart, RITUAL.igniteEnd, time);
    const flash = Math.max(
      0,
      1 - Math.abs(time - RITUAL.flashAt) / RITUAL.flashSpan,
    );

    material.uniforms.uIntro.value = intro;
    material.uniforms.uConverge.value = converge;
    dipperMaterial.uniforms.uLink.value = link;
    dipperMaterial.uniforms.uIntro.value = intro;
    lineMaterial.uniforms.uLink.value = link;
    lineMaterial.uniforms.uIntro.value = intro;
    mainMaterial.uniforms.uIgnite.value = ignite;
    mainMaterial.uniforms.uFlash.value = flash;

    const camZ =
      RITUAL.camStart -
      (RITUAL.camStart - CAMERA_Z) *
        smoothstep(RITUAL.camMoveStart, RITUAL.camMoveEnd, time);
    const yaw =
      RITUAL.yawMax * (1 - smoothstep(RITUAL.yawStart, RITUAL.yawEnd, time));

    camera.position.set(
      Math.sin(yaw) * camZ + pointerCurrent.x * 0.42,
      -pointerCurrent.y * 0.28 + Math.sin(yaw * 0.4) * 0.55,
      Math.cos(yaw) * camZ,
    );
    camera.lookAt(0, 0, 0);
    camera.rotation.z = pointerCurrent.x * 0.015;
  };

  const renderFrame = (): void => {
    if (stopped) return;
    timer.update();
    const rawDelta = timer.getDelta();
    const delta = Math.min(Math.max(rawDelta, 0), 1 / 30);
    accumulated += Math.min(Math.max(rawDelta, 0), 0.5);

    material.uniforms.uTime.value = accumulated;
    dipperMaterial.uniforms.uTime.value = accumulated;

    const damping = 1 - Math.exp(-3.4 * delta);
    pointerCurrent.x += (pointerTarget.x - pointerCurrent.x) * damping;
    pointerCurrent.y += (pointerTarget.y - pointerCurrent.y) * damping;

    const ritualTime = Math.min(accumulated, RITUAL.end);
    applyRitual(ritualTime);

    if (!settled && accumulated >= RITUAL.end) {
      settled = true;
      container.dataset.heroRitual = 'settled';
    }

    renderer.render(scene, camera);

    frameTimes.push(accumulated);
    while (
      frameTimes.length > 0 &&
      accumulated - frameTimes[0] > 1.2
    ) {
      frameTimes.shift();
    }
    metricsClock += delta;
    if (metricsClock >= 0.5) {
      metricsClock = 0;
      metrics.dataset.fps = String(Math.round(frameTimes.length / 1.2));
      metrics.dataset.drawCalls = String(renderer.info.render.calls);
    }

    if (!announced) {
      announced = true;
      callbacks.current.onReady?.();
    }
  };

  const syncLoop = (): void => {
    if (stopped) return;
    const shouldRun = isVisible && !document.hidden;
    if (shouldRun && !running) {
      running = true;
      timer.reset();
      renderer.setAnimationLoop(renderFrame);
    } else if (!shouldRun && running) {
      running = false;
      renderer.setAnimationLoop(null);
      resetPointer();
    }
  };

  const handleContextLost = (event: Event): void => {
    event.preventDefault();
    if (stopped) return;
    stopped = true;
    running = false;
    renderer.setAnimationLoop(null);
    callbacks.current.onFailure?.();
  };

  const dispose = (): void => {
    stopped = true;
    running = false;
    visibilityObserver?.disconnect();
    resizeObserver?.disconnect();
    document.removeEventListener('visibilitychange', syncLoop);
    window.removeEventListener('pointermove', handlePointerMove);
    document.removeEventListener('mouseleave', resetPointer);
    canvas.removeEventListener('webglcontextlost', handleContextLost);
    renderer.setAnimationLoop(null);
    timer.dispose();
    geometry.dispose();
    material.dispose();
    dipperGeometry.dispose();
    dipperMaterial.dispose();
    lineGeometry.dispose();
    lineMaterial.dispose();
    mainGeometry.dispose();
    mainMaterial.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
    canvas.remove();
    delete container.dataset.heroRitual;
  };

  resize();

  if (prefersReduced) {
    container.dataset.heroRitual = 'static';
    metrics.dataset.quality = 'reduced';
    material.uniforms.uTime.value = 0;
    dipperMaterial.uniforms.uTime.value = 0;
    applyRitual(RITUAL.end);
    renderer.render(scene, camera);
    metrics.dataset.fps = '0';
    metrics.dataset.drawCalls = String(renderer.info.render.calls);
    announced = true;
    callbacks.current.onReady?.();
    return dispose;
  }

  container.dataset.heroRitual = 'running';

  resizeObserver = new ResizeObserver(() => resize());
  resizeObserver.observe(container);

  visibilityObserver = new IntersectionObserver(
    (entries: IntersectionObserverEntry[]) => {
      const [entry] = entries;
      if (!entry) return;
      isVisible = entry.isIntersecting;
      syncLoop();
    },
    { threshold: 0.01 },
  );
  visibilityObserver.observe(container);

  document.addEventListener('visibilitychange', syncLoop);
  window.addEventListener('pointermove', handlePointerMove, {
    passive: true,
  });
  document.addEventListener('mouseleave', resetPointer);
  canvas.addEventListener('webglcontextlost', handleContextLost);

  syncLoop();
  return dispose;
}

export default function HeroStarfield({
  className,
  onReady,
  onFailure,
}: HeroStarfieldProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const callbacksRef = useRef<HeroStarfieldCallbacks>({ onReady, onFailure });

  useEffect(() => {
    callbacksRef.current = { onReady, onFailure };
  }, [onReady, onFailure]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let disposed = false;
    let teardown: (() => void) | null = null;

    const start = async (): Promise<void> => {
      try {
        const THREE = await import('three');
        if (disposed) return;
        const palette = readPalette();
        if (!palette) {
          callbacksRef.current.onFailure?.();
          return;
        }
        teardown = setupStarfield(THREE, container, palette, callbacksRef);
      } catch (error) {
        logger.error('Hero starfield 3D failed', error);
        if (!disposed) callbacksRef.current.onFailure?.();
      }
    };

    void start();

    return () => {
      disposed = true;
      teardown?.();
    };
  }, []);

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      className={
        className ?? 'pointer-events-none absolute inset-0 h-full w-full'
      }
    />
  );
}
