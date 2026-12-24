import { useEffect, useRef } from 'react';

import usePrefersReducedMotion from '@/hooks/usePrefersReducedMotion';

const STAR_COUNT = 280;

interface SkyStar {
  x: number;
  y: number;
  size: number;
  alpha: number;
  warm: boolean;
  layer: 'far' | 'mid' | 'near';
}

const seededRandom = (seed: number): (() => number) => {
  let value = seed >>> 0;
  return (): number => {
    value = (value + 0x6d2b79f5) >>> 0;
    let next = Math.imul(value ^ (value >>> 15), 1 | value);
    next = (next + Math.imul(next ^ (next >>> 7), 61 | next)) ^ next;
    return ((next ^ (next >>> 14)) >>> 0) / 4_294_967_296;
  };
};

const buildStars = (): SkyStar[] => {
  const random = seededRandom(0x0b1d0);
  return Array.from({ length: STAR_COUNT }, (_, index) => {
    const layer = index < 130 ? 'far' : index < 225 ? 'mid' : 'near';
    const size =
      layer === 'far'
        ? 0.35 + random() * 0.45
        : layer === 'mid'
          ? 0.65 + random() * 0.8
          : 1.1 + random() * 1.15;
    const alpha =
      layer === 'far'
        ? 0.12 + random() * 0.2
        : layer === 'mid'
          ? 0.2 + random() * 0.26
          : 0.34 + random() * 0.34;
    return {
      x: random(),
      y: random(),
      size,
      alpha,
      warm: index % 19 === 0,
      layer,
    };
  });
};

export default function CosmosBackdrop() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const reduced = usePrefersReducedMotion();

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext('2d');
    if (!context) return;

    const stars = buildStars();
    let frame = 0;
    const rootStyles = window.getComputedStyle(document.documentElement);
    const warm = rootStyles.getPropertyValue('--bd-accent-soft').trim() || '#f0c47c';
    const cool = rootStyles.getPropertyValue('--bd-fg').trim() || '#dfe7f5';

    const draw = (): void => {
      const width = window.innerWidth;
      const height = window.innerHeight;
      const scrollY = window.scrollY;
      const layerShift: Record<SkyStar['layer'], number> = reduced
        ? { far: 0, mid: 0, near: 0 }
        : { far: 0.06, mid: 0.12, near: 0.2 };
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      context.clearRect(0, 0, width, height);

      stars.forEach((star) => {
        const x = star.x * width;
        const y =
          (star.y * height + scrollY * layerShift[star.layer]) % height;
        context.globalAlpha = star.alpha;
        context.fillStyle = star.warm ? warm : cool;
        context.beginPath();
        context.arc(x, y, star.size, 0, Math.PI * 2);
        context.fill();
      });
      context.globalAlpha = 1;
    };

    const schedule = (): void => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(draw);
    };

    draw();
    window.addEventListener('resize', schedule, { passive: true });
    if (!reduced) {
      window.addEventListener('scroll', schedule, { passive: true });
    }
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', schedule);
      window.removeEventListener('scroll', schedule);
    };
  }, [reduced]);

  return (
    <div
      aria-hidden="true"
      className="bd-space-bg pointer-events-none fixed inset-0 -z-10 overflow-hidden"
    >
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />
      <div className="bd-vignette absolute inset-0" />
      <div className="bd-grain absolute inset-0" />
    </div>
  );
}
