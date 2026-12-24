import React, { useEffect, useState, type RefObject } from 'react';
import { motion, useScroll, useSpring, useTransform } from 'framer-motion';
import { cn } from '@/lib/utils';
import WhaleMascot from '@client/src/components/mascot/WhaleMascot';
import { usePrefersReducedMotion } from '@client/src/hooks/usePrefersReducedMotion';

interface LogoRects {
  originX: number;
  originY: number;
  targetX: number;
  targetY: number;
}

interface FlyingLogoProps {
  targetRef: RefObject<HTMLButtonElement | null>;
  active: boolean;
  pixel: boolean;
  pixelLabel: string;
  mascotLabel: string;
  onToggle: () => void;
}

const BASE_SIZE: number = 68;
const FLY_DISTANCE: number = 700;
const START_SIZE: number = 192;

const FlyingLogo: React.FC<FlyingLogoProps> = ({
  targetRef,
  active,
  pixel,
  pixelLabel,
  mascotLabel,
  onToggle,
}) => {
  const [rects, setRects] = useState<LogoRects | null>(null);
  const reduced: boolean = usePrefersReducedMotion();
  const { scrollY } = useScroll();
  const rawProgress = useTransform(scrollY, [0, FLY_DISTANCE], [0, 1]);
  const progress = useSpring(rawProgress, {
    stiffness: 180,
    damping: 28,
    mass: 0.6,
  });
  const opacity = useTransform(
    progress,
    [0, 0.9, 0.97, 1],
    [0.9, 0.9, 0, 1],
  );
  const zIndex = useTransform(
    progress,
    [0, 0.9, 0.97, 1],
    [-1, -1, 45, 60],
  );
  const transform = useTransform(progress, (value: number): string => {
    if (!rects) {
      return 'translate3d(-9999px, -9999px, 0) scale(1)';
    }
    const centerX: number =
      rects.originX + (rects.targetX - rects.originX) * value;
    const centerY: number =
      rects.originY + (rects.targetY - rects.originY) * value;
    const startScale: number = START_SIZE / BASE_SIZE;
    const scale: number = startScale + (1 - startScale) * value;
    return `translate3d(${centerX - BASE_SIZE / 2}px, ${centerY - BASE_SIZE / 2}px, 0) scale(${scale})`;
  });

  useEffect((): (() => void) => {
    const measure = (): void => {
      const originEl: Element | null = document.querySelector(
        '[data-flying-logo-origin]',
      );
      const targetEl: HTMLButtonElement | null = targetRef.current;
      if (!originEl || !targetEl) {
        return;
      }
      const originRect: DOMRect = originEl.getBoundingClientRect();
      const targetRect: DOMRect = targetEl.getBoundingClientRect();
      setRects({
        originX: originRect.left + originRect.width / 2,
        originY: originRect.top + originRect.height / 2,
        targetX: targetRect.left + targetRect.width / 2,
        targetY: targetRect.top + targetRect.height / 2,
      });
    };
    const frame: number = window.requestAnimationFrame(measure);
    const timer: number = window.setTimeout(measure, 400);
    window.addEventListener('resize', measure);
    return (): void => {
      window.cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      window.removeEventListener('resize', measure);
    };
  }, [targetRef]);

  if (reduced || !rects) {
    return null;
  }

  return (
    <motion.div
      aria-hidden={!active}
      style={{ transform, opacity, zIndex }}
      className="pointer-events-none fixed left-0 top-0 z-[60] h-[68px] w-[68px]"
    >
      <button
        type="button"
        onClick={onToggle}
        aria-label={pixelLabel}
        aria-pressed={pixel}
        tabIndex={active ? 0 : -1}
        className={cn(
          'pixel-toggle-btn h-[68px] w-[68px]',
          active ? 'pointer-events-auto' : 'pointer-events-none',
        )}
      >
        <WhaleMascot
          mood="happy"
          pixelState="idle"
          variant="avatar"
          size={64}
          animated={false}
          interactive={false}
          label={mascotLabel}
        />
      </button>
    </motion.div>
  );
};

export default FlyingLogo;
