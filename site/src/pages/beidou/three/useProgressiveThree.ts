import { useEffect, useState, type RefObject } from 'react';

import useThreeCapability from './useThreeCapability';

type LoadMode = 'idle' | 'in-view';

export default function useProgressiveThree<T extends HTMLElement>(
  mode: LoadMode,
  targetRef?: RefObject<T | null>,
) {
  const { enabled, reason, markFailed } = useThreeCapability();
  const [shouldLoad, setShouldLoad] = useState(false);

  useEffect(() => {
    if (!enabled) {
      setShouldLoad(false);
      return;
    }

    if (mode === 'idle') {
      const timer = window.setTimeout(() => setShouldLoad(true), 350);
      return () => window.clearTimeout(timer);
    }

    const target = targetRef?.current;
    if (!target) return;

    let loaded = false;
    let observer: IntersectionObserver | null = null;

    const reveal = () => {
      if (loaded) return;
      const rect = target.getBoundingClientRect();
      if (rect.top < window.innerHeight + 320 && rect.bottom > -320) {
        loaded = true;
        setShouldLoad(true);
        observer?.disconnect();
        window.removeEventListener('scroll', reveal);
      }
    };

    observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        loaded = true;
        setShouldLoad(true);
        observer?.disconnect();
        window.removeEventListener('scroll', reveal);
      },
      { rootMargin: '320px 0px' },
    );

    observer.observe(target);
    const frame = window.requestAnimationFrame(reveal);
    window.addEventListener('scroll', reveal, { passive: true });

    return () => {
      window.cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener('scroll', reveal);
    };
  }, [enabled, mode, targetRef]);

  return {
    enabled,
    shouldLoad: enabled && shouldLoad,
    reason,
    markFailed,
  };
}
