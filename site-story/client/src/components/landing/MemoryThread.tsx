import React, { useEffect, useState } from 'react';
import { useLanguage } from '@client/src/i18n/LanguageContext';
import { usePrefersReducedMotion } from '@client/src/hooks/usePrefersReducedMotion';
import { useVisible } from '@client/src/hooks/useVisible';
import { threadCopy, type ThreadCopy } from '@client/src/pages/landing/copy/thread';

const NODE_POSITIONS: number[] = [12, 31, 50, 69, 88];

const MemoryThread: React.FC = () => {
  const { lang } = useLanguage();
  const t: ThreadCopy = threadCopy[lang];
  const reduced: boolean = usePrefersReducedMotion();
  const [rootRef, visible] = useVisible<HTMLDivElement>();
  const [progress, setProgress] = useState<number>(0);

  useEffect((): (() => void) | undefined => {
    if (reduced) {
      setProgress(1);
      return undefined;
    }
    if (!visible) {
      return undefined;
    }
    let raf: number = 0;
    const update = (): void => {
      raf = 0;
      const el: HTMLDivElement | null = rootRef.current;
      if (!el) {
        return;
      }
      const rect: DOMRect = el.getBoundingClientRect();
      const vh: number =
        window.innerHeight || document.documentElement.clientHeight || 1;
      if (rect.bottom <= 0 || rect.top >= vh) {
        return;
      }
      const total: number = rect.height + vh * 0.4;
      const passed: number = vh * 0.88 - rect.top;
      const next: number = Math.min(1, Math.max(0, passed / total));
      setProgress(next);
    };
    const onScroll = (): void => {
      if (!raf) {
        raf = window.requestAnimationFrame(update);
      }
    };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return (): void => {
      if (raf) {
        window.cancelAnimationFrame(raf);
      }
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, [reduced, visible, rootRef]);

  return (
    <div
      ref={rootRef}
      role="group"
      aria-label={t.ariaLabel}
      data-thread-progress={Math.round(progress * 100)}
      className="overflow-x-clip bg-background"
    >
      <div className="mx-auto max-w-6xl px-5 py-0 md:px-8">
        <div className="relative h-[108px] w-full">
          <span className="font-pixel absolute left-0 top-0 text-[12px] leading-none text-muted-foreground">
            {t.label}
          </span>
          <svg
            viewBox="0 0 1000 88"
            preserveAspectRatio="none"
            aria-hidden="true"
            className="absolute inset-x-0 top-7 h-[70px] w-full overflow-visible"
          >
            <path
              d="M 8 44 C 96 14, 150 74, 250 44 S 400 14, 500 44 S 650 74, 750 44 S 904 14, 992 44"
              fill="none"
              stroke="var(--border)"
              strokeWidth="3"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
            />
            <path
              d="M 8 44 C 96 14, 150 74, 250 44 S 400 14, 500 44 S 650 74, 750 44 S 904 14, 992 44"
              fill="none"
              stroke="var(--primary)"
              strokeWidth="3"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
              pathLength={1}
              strokeDasharray={1}
              strokeDashoffset={1 - progress}
            />
          </svg>
          {t.nodes.map((node: string, index: number) => {
            const left: number = NODE_POSITIONS[index] ?? 50;
            const lit: boolean = progress >= left / 100;
            return (
              <div
                key={node}
                className="absolute top-[56px] flex -translate-x-1/2 flex-col items-center gap-1"
                style={{ left: `${left}%` }}
              >
                <span
                  aria-hidden="true"
                  className={
                    lit
                      ? 'block h-2 w-2 scale-150 bg-primary transition-transform duration-[var(--dur-fast)]'
                      : 'block h-2 w-2 scale-100 bg-border transition-transform duration-[var(--dur-fast)]'
                  }
                />
                <span
                  className={
                    lit
                      ? 'font-pixel whitespace-nowrap text-[12px] leading-none text-sea-deep transition-colors duration-[var(--dur-fast)]'
                      : 'font-pixel whitespace-nowrap text-[12px] leading-none text-muted-foreground transition-colors duration-[var(--dur-fast)]'
                  }
                >
                  {node}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export default MemoryThread;
