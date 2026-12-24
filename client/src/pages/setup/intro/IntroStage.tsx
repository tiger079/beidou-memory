import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import BrandIcon from '@client/src/components/BrandIcon';
import SplitText from '@client/src/components/SplitText';
import { Button } from '@client/src/components/ui/button';
import { useMotionDisabled } from '@client/src/platform/motion-preference';
import { logger } from '@client/src/platform/logger';
import {
  decideIntroProfile,
  detectIntroDevice,
  INTRO_HINT_KEY,
  INTRO_PROMPT_KEY,
  INTRO_TIMINGS,
  type IntroProfile,
  type IntroQuality,
} from './intro-config';
import { createIntroRenderer, type IntroRenderer } from './intro-renderer';
import { useIntroTimeline } from './use-intro-timeline';

interface IntroStageProps {
  onEnter: () => void;
  onSkip: () => void;
}

const staticStarStyle: CSSProperties = {
  backgroundImage:
    'radial-gradient(circle at 22% 28%, rgba(223,231,245,.82) 0 1px, transparent 1.5px),'
    + 'radial-gradient(circle at 72% 18%, rgba(223,231,245,.6) 0 1px, transparent 1.5px),'
    + 'radial-gradient(circle at 86% 66%, rgba(240,192,120,.72) 0 1px, transparent 1.5px),'
    + 'radial-gradient(circle at 38% 78%, rgba(223,231,245,.56) 0 1px, transparent 1.5px)',
};

const isSkipTarget = (target: EventTarget | null): boolean =>
  target instanceof Element && target.closest('[data-intro-skip]') !== null;

const isStarTarget = (target: EventTarget | null): boolean =>
  target instanceof Element && target.closest('[data-intro-star]') !== null;

const IntroStage: React.FC<IntroStageProps> = ({ onEnter, onSkip }) => {
  const { t } = useTranslation('setupIntro');
  const motionDisabled = useMotionDisabled();
  const [fallback, setFallback] = useState(false);
  const [quality, setQuality] = useState<IntroQuality>('full');
  const [qualityScale, setQualityScale] = useState(1);
  const [staticFrame, setStaticFrame] = useState(motionDisabled);
  const [entering, setEntering] = useState(false);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const starRef = useRef<HTMLButtonElement | null>(null);
  const rendererRef = useRef<IntroRenderer | null>(null);
  const translateRef = useRef<(key: string) => string>((key: string) => key);
  translateRef.current = (key: string): string => t(key);
  const enterTimerRef = useRef<number | null>(null);
  const { phase, elapsedRef, setPhase, arm } = useIntroTimeline(motionDisabled);
  const deviceFacts = useMemo(() => detectIntroDevice(), []);
  const handleStatic = useCallback((): void => {
    setStaticFrame(true);
    arm();
  }, [arm]);

  const profile = useMemo<IntroProfile>(
    () =>
      decideIntroProfile({
        motionDisabled,
        hardwareConcurrency: navigator.hardwareConcurrency || 8,
        deviceMemory:
          typeof (navigator as Navigator & { deviceMemory?: number }).deviceMemory === 'number'
            ? (navigator as Navigator & { deviceMemory: number }).deviceMemory
            : null,
        ...deviceFacts,
      }),
    [deviceFacts, motionDisabled],
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let renderer: IntroRenderer | null = null;
    try {
      renderer = createIntroRenderer(canvas, {
        profile,
        getElapsed: () => elapsedRef.current,
        getStarLabel: (labelKey: string): string => translateRef.current(labelKey),
        onFrame: (frame: number, elapsed: number) => {
          if (!stageRef.current) return;
          stageRef.current.dataset.introFrame = String(frame);
          stageRef.current.dataset.introElapsed = String(Math.round(elapsed));
        },
        onStatic: handleStatic,
        onQuality: setQuality,
        onScale: setQualityScale,
      });
      rendererRef.current = renderer;
      renderer.start();
    } catch (error) {
      logger.warn('安装开场 Canvas 初始化失败，使用静态星空', error);
      setFallback(true);
      setStaticFrame(true);
      if (stageRef.current) stageRef.current.dataset.introFrame = '1';
    }
    return () => {
      renderer?.destroy();
      rendererRef.current = null;
    };
  }, [profile, handleStatic, arm]);

  useEffect(() => {
    if (phase !== 'armed') return;
    starRef.current?.focus({ preventScroll: true });
  }, [phase]);

  useEffect(() => () => {
    if (enterTimerRef.current !== null) window.clearTimeout(enterTimerRef.current);
  }, []);

  const triggerEnter = useCallback((): void => {
    if (phase !== 'armed' || entering) return;
    setEntering(true);
    setPhase('entering');
    rendererRef.current?.enter();
    const delay = motionDisabled ? 120 : 600;
    enterTimerRef.current = window.setTimeout(() => {
      onEnter();
    }, delay);
  }, [entering, motionDisabled, onEnter, phase, setPhase]);

  const triggerSkip = useCallback((): void => {
    if (entering) return;
    onSkip();
  }, [entering, onSkip]);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent): void => {
      if (phase !== 'playing') return;
      if (isSkipTarget(event.target) || isStarTarget(event.target)) return;
      arm();
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (phase === 'entering') return;
      if (event.key === 'Escape') {
        event.preventDefault();
        triggerSkip();
        return;
      }
      if ((event.key === 'Enter' || event.key === ' ') && phase === 'armed') {
        if (event.target !== starRef.current) {
          event.preventDefault();
          triggerEnter();
        }
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [arm, phase, triggerEnter, triggerSkip]);

  const stageClass =
    'relative isolate h-[100dvh] min-h-[480px] overflow-hidden bg-background text-foreground';

  return (
    <div
      ref={stageRef}
      className={stageClass}
      data-intro-state={phase}
      data-intro-quality={quality}
      data-intro-scale={qualityScale}
      data-intro-lowend={profile.lowEnd ? '1' : '0'}
      data-intro-static={staticFrame ? '1' : '0'}
      data-intro-frame="0"
      data-intro-elapsed="0"
      style={{
        backgroundImage:
          'var(--bd-sky), radial-gradient(70% 60% at 78% 80%, rgba(240, 192, 120, .055), transparent 70%)',
      }}
    >
      <canvas
        ref={canvasRef}
        aria-hidden
        className="pointer-events-none absolute inset-0 z-0 h-full w-full"
      />
      {fallback && (
        <>
          <div className="pointer-events-none absolute inset-0 z-0 bg-[var(--bd-sky)]" />
          <div
            className="pointer-events-none absolute inset-0 z-0 opacity-80"
            style={staticStarStyle}
          />
          <div
            aria-hidden
            className="bd-grain pointer-events-none absolute inset-0 z-[6]"
          />
          <div className="pointer-events-none absolute left-1/2 top-1/2 z-0 h-16 w-16 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(circle,rgba(255_248_234_.9)_0,rgba(240_192_120_.42)_24%,transparent_70%)]" />
        </>
      )}

      <div
        aria-hidden
        className="bd-vignette pointer-events-none absolute inset-0 z-[5]"
      />
      {quality === 'full' && (
        <div
          aria-hidden
          className="bd-grain pointer-events-none absolute inset-0 z-[6]"
        />
      )}

      <div className="pointer-events-none absolute inset-x-0 top-[calc(50%+68px)] z-10 flex flex-col items-center gap-2 px-6 text-center">
        {phase === 'armed' && (
          <>
            <p className="text-[13px] leading-relaxed text-foreground">
              <SplitText text={t(INTRO_PROMPT_KEY)} />
            </p>
            <p id="intro-hint" className="text-xs text-muted-foreground">
              {t(INTRO_HINT_KEY)}
            </p>
          </>
        )}
        <span className="sr-only" id="intro-sr-hint">
          {t('srHint', { prompt: t(INTRO_PROMPT_KEY), hint: t(INTRO_HINT_KEY) })}
        </span>
      </div>

      <button
        ref={starRef}
        type="button"
        data-intro-star
        aria-label={t(INTRO_PROMPT_KEY)}
        aria-describedby="intro-sr-hint"
        disabled={phase !== 'armed' || entering}
        onClick={triggerEnter}
        className="absolute left-1/2 top-1/2 z-20 h-[88px] w-[88px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-transparent outline-none focus-visible:ring-1 focus-visible:ring-primary/60 disabled:cursor-default"
      />

      <div className="absolute bottom-[calc(16px+env(safe-area-inset-bottom))] right-4 z-20">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          data-intro-skip
          onPointerDown={(event) => event.stopPropagation()}
          onClick={triggerSkip}
          className="text-muted-foreground hover:text-foreground"
        >
          {t('skip')}
        </Button>
      </div>

      <div className="absolute bottom-[calc(16px+env(safe-area-inset-bottom))] left-4 z-20 flex items-center gap-2 text-xs text-muted-foreground">
        <BrandIcon size={16} className="text-primary" />
        <span>{t('brand')}</span>
      </div>

      {!motionDisabled && (
        <div
          className={`pointer-events-none absolute inset-0 z-30 bg-[#f4f7ff] transition-opacity duration-[180ms] ease-out ${
            entering ? 'opacity-90' : 'opacity-0'
          }`}
        />
      )}
    </div>
  );
};

export default IntroStage;
