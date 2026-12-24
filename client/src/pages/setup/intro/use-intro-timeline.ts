import { useCallback, useEffect, useRef, useState } from 'react';
import { INTRO_TIMINGS } from './intro-config';

export type IntroPhase = 'playing' | 'armed' | 'entering' | 'done';

export interface IntroTimeline {
  phase: IntroPhase;
  elapsedRef: React.MutableRefObject<number>;
  setPhase: React.Dispatch<React.SetStateAction<IntroPhase>>;
  arm: () => void;
}

/**
 * 可见时钟只累计页面可见时的时间。渲染器与阶段判定共用 elapsedRef，
 * 隐藏标签页时暂停，回到页面后从暂停处继续，不累计隐藏时长。
 */
export const useIntroTimeline = (motionDisabled: boolean): IntroTimeline => {
  const [phase, setPhase] = useState<IntroPhase>(motionDisabled ? 'armed' : 'playing');
  const elapsedRef = useRef<number>(motionDisabled ? INTRO_TIMINGS.armedAt : 0);
  const phaseRef = useRef<IntroPhase>(motionDisabled ? 'armed' : 'playing');

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  useEffect(() => {
    if (motionDisabled) {
      elapsedRef.current = INTRO_TIMINGS.armedAt;
      phaseRef.current = 'armed';
      setPhase('armed');
      return;
    }

    let raf = 0;
    let lastNow = performance.now();
    const tick = (now: number): void => {
      const dt = Math.min(Math.max(0, now - lastNow), 100);
      lastNow = now;
      if (!document.hidden) {
        elapsedRef.current += dt;
        if (
          phaseRef.current === 'playing'
          && elapsedRef.current >= INTRO_TIMINGS.armedAt
        ) {
          elapsedRef.current = INTRO_TIMINGS.armedAt;
          phaseRef.current = 'armed';
          setPhase('armed');
        }
      }
      raf = requestAnimationFrame(tick);
    };
    const onVisibility = (): void => {
      lastNow = performance.now();
    };

    document.addEventListener('visibilitychange', onVisibility);
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [motionDisabled]);

  const arm = useCallback((): void => {
    if (phaseRef.current !== 'playing') return;
    phaseRef.current = 'armed';
    elapsedRef.current = Math.max(elapsedRef.current, INTRO_TIMINGS.armedAt);
    setPhase('armed');
  }, []);

  return { phase, elapsedRef, setPhase, arm };
};
