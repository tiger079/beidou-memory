import { useEffect, useRef } from 'react';
import { useMotionDisabled } from '@client/src/platform/motion-preference';

const SIZE = 220;
const DURATION_MS = 1100;
const STAR_COUNT = 30;
const TONE = ['#f2d6a8', '#e8a33d'];

interface CelebrationStar {
  angle: number;
  distance: number;
  radius: number;
  delay: number;
  tone: string;
}

const buildStars = (): CelebrationStar[] =>
  Array.from({ length: STAR_COUNT }, (_, index) => ({
    angle: (Math.PI * 2 * index) / STAR_COUNT + Math.random() * 0.35,
    distance: 34 + Math.random() * 58,
    radius: 1 + Math.random() * 1.5,
    delay: Math.random() * 130,
    tone: TONE[index % 2],
  }));

/** 一次性庆祝：画布中心星点扩散，≤1.1s 结束，不进循环。 */
const WizardCelebrate: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const disabled = useMotionDisabled();

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr: number = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = SIZE * dpr;
    canvas.height = SIZE * dpr;
    const context = canvas.getContext('2d');
    if (!context) return;
    context.setTransform(dpr, 0, 0, dpr, 0, 0);

    const center: number = SIZE / 2;
    const stars: CelebrationStar[] = buildStars();

    const draw = (progress: number): void => {
      context.clearRect(0, 0, SIZE, SIZE);

      // 中心确认环：扩散后淡出
      context.beginPath();
      context.arc(center, center, 22 + progress * 34, 0, Math.PI * 2);
      context.strokeStyle = `rgba(232, 163, 61, ${0.5 * (1 - progress)})`;
      context.lineWidth = 1.2;
      context.stroke();

      for (const star of stars) {
        const local: number = Math.max(
          0,
          Math.min(1, (progress * DURATION_MS - star.delay) / (DURATION_MS * 0.72)),
        );
        const eased: number = 1 - (1 - local) ** 3;
        const alpha: number = 1 - eased;
        if (alpha <= 0.01) continue;
        const radius: number = 10 + star.distance * eased;
        context.beginPath();
        context.arc(
          center + Math.cos(star.angle) * radius,
          center + Math.sin(star.angle) * radius,
          star.radius,
          0,
          Math.PI * 2,
        );
        context.fillStyle = star.tone;
        context.globalAlpha = alpha;
        context.fill();
      }
      context.globalAlpha = 1;
    };

    // 动效关闭时停终态：画一次扩散完成的静态帧，不排 rAF
    if (disabled) {
      draw(1);
      return;
    }

    const startedAt: number = performance.now();
    let frameId = 0;
    const loop = (now: number): void => {
      const progress: number = Math.min(1, (now - startedAt) / DURATION_MS);
      draw(progress);
      if (progress < 1) frameId = requestAnimationFrame(loop);
    };
    frameId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frameId);
  }, [disabled]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden
      data-testid="wizard-celebrate"
      className="pointer-events-none block"
      style={{ width: SIZE, height: SIZE }}
    />
  );
};

export default WizardCelebrate;
