import { useRef, type PointerEvent, type ReactNode } from 'react';

import { cn } from '@/lib/utils';
import { useMotionTier } from '../motion';

interface TiltPanelProps {
  children: ReactNode;
  className?: string;
  maxTilt?: number;
  glow?: boolean;
}

const FINE_POINTER = '(hover: hover) and (pointer: fine)';

export default function TiltPanel({
  children,
  className,
  maxTilt = 5,
  glow = true,
}: TiltPanelProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const glowRef = useRef<HTMLSpanElement>(null);
  const reduced = useMotionTier() === 'reduced';

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>): void => {
    if (reduced) return;
    if (!window.matchMedia(FINE_POINTER).matches) return;
    const panel = panelRef.current;
    if (!panel) return;
    const rect = panel.getBoundingClientRect();
    const ratioX = (event.clientX - rect.left) / rect.width - 0.5;
    const ratioY = (event.clientY - rect.top) / rect.height - 0.5;
    panel.style.transform = `perspective(900px) rotateX(${(-ratioY * maxTilt).toFixed(2)}deg) rotateY(${(ratioX * maxTilt).toFixed(2)}deg)`;
    const glowNode = glowRef.current;
    if (!glowNode) return;
    glowNode.style.transform = `translate(${(event.clientX - rect.left).toFixed(1)}px, ${(event.clientY - rect.top).toFixed(1)}px)`;
    glowNode.style.opacity = '0.16';
  };

  const handlePointerLeave = (): void => {
    const panel = panelRef.current;
    if (panel) panel.style.transform = '';
    const glowNode = glowRef.current;
    if (glowNode) glowNode.style.opacity = '0';
  };

  return (
    <div
      ref={panelRef}
      data-motion="depth"
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className={cn(
        'relative overflow-hidden transition-transform duration-150 ease-out',
        className,
      )}
    >
      {glow && (
        <span
          aria-hidden="true"
          ref={glowRef}
          className="pointer-events-none absolute left-0 top-0 -ml-32 -mt-32 size-64 rounded-full opacity-0 transition-opacity duration-300"
          style={{
            backgroundImage:
              'radial-gradient(circle, var(--bd-accent) 0%, transparent 68%)',
          }}
        />
      )}
      {children}
    </div>
  );
}
