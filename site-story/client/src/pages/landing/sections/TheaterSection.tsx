import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion, useScroll, useTransform } from 'framer-motion';
import { Pause, Play, RotateCcw } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import SectionShell from '@client/src/components/landing/SectionShell';
import Reveal from '@client/src/components/landing/Reveal';
import { useInView } from '@client/src/hooks/useInView';
import { useVisible } from '@client/src/hooks/useVisible';
import { usePrefersReducedMotion } from '@client/src/hooks/usePrefersReducedMotion';
import { useLanguage } from '@client/src/i18n/LanguageContext';
import type { Lang } from '@client/src/i18n/lang';
import { SECTION_IDS } from '../site';
import { theaterCopy, type TheaterCopy } from '../copy/theater';
import TheaterScene from './theater/TheaterScene';
import './theater.css';

const SCENE_COUNT: number = 5;
const SCENE_DURATIONS_MS: number[] = [4400, 4500, 6800, 5000, 4600];
const DEFAULT_SCENE_MS: number = 5000;
const SCENE_INDICES: number[] = [0, 1, 2, 3, 4];
const TOTAL_LABEL: string = String(SCENE_COUNT).padStart(2, '0');

const formatSceneNumber = (index: number): string =>
  String(index + 1).padStart(2, '0');

interface PlaybackState {
  scene: number;
  run: number;
}

const INITIAL_PLAYBACK: PlaybackState = { scene: 0, run: 0 };

const TheaterSection: React.FC = () => {
  const { lang } = useLanguage();
  const t: TheaterCopy = theaterCopy[lang];
  const reduced: boolean = usePrefersReducedMotion();
  const { scrollY } = useScroll();
  const windowScale = useTransform(scrollY, [0, 700], [0.94, 1]);
  const [stageRef, inView] = useInView<HTMLDivElement>(0.35);
  const [cardRef, stageVisible] = useVisible<HTMLDivElement>();
  const [playback, setPlayback] = useState<PlaybackState>(INITIAL_PLAYBACK);
  const [started, setStarted] = useState<boolean>(false);
  const [paused, setPaused] = useState<boolean>(false);
  const prevLangRef = useRef<Lang>(lang);
  const scene: number = playback.scene;

  useEffect(() => {
    if (reduced || started || !inView) {
      return;
    }
    setStarted(true);
    setPlayback((prev: PlaybackState) => ({
      scene: 0,
      run: prev.run + 1,
    }));
  }, [reduced, started, inView]);

  useEffect(() => {
    if (prevLangRef.current === lang) {
      return;
    }
    prevLangRef.current = lang;
    setPlayback((prev: PlaybackState) => ({
      scene: prev.scene,
      run: prev.run + 1,
    }));
  }, [lang]);

  useEffect(() => {
    if (
      reduced ||
      !started ||
      paused ||
      !stageVisible ||
      playback.scene >= SCENE_COUNT - 1
    ) {
      return;
    }
    const duration: number =
      SCENE_DURATIONS_MS[playback.scene] ?? DEFAULT_SCENE_MS;
    const timer: number = window.setTimeout(() => {
      setPlayback((prev: PlaybackState) => ({
        scene: Math.min(prev.scene + 1, SCENE_COUNT - 1),
        run: prev.run,
      }));
    }, duration);
    return () => window.clearTimeout(timer);
  }, [reduced, started, paused, stageVisible, playback]);

  const handleSelect = useCallback((index: number): void => {
    setStarted(true);
    setPaused(false);
    setPlayback((prev: PlaybackState) => ({
      scene: index,
      run: prev.run + 1,
    }));
  }, []);

  const handleReplay = useCallback((): void => {
    setStarted(true);
    setPaused(false);
    setPlayback((prev: PlaybackState) => ({
      scene: 0,
      run: prev.run + 1,
    }));
  }, []);

  const handleTogglePause = useCallback((): void => {
    setPaused((prev: boolean) => !prev);
  }, []);

  return (
    <SectionShell
      id={SECTION_IDS.theater}
      eyebrow={t.eyebrow}
      title={t.title}
      lead={t.lead}
      tone="sea"
      className="pb-8 md:pb-10"
    >
      <div ref={stageRef} className="min-w-0">
        {reduced ? (
          <div className="min-w-0">
            <p className="mb-5 inline-flex items-center rounded-full bg-card px-4 py-1.5 text-sm font-medium text-muted-foreground">
              {t.staticHint}
            </p>
            <ol className="flex flex-col gap-6 md:gap-8">
              {SCENE_INDICES.map((index: number) => (
                <li key={index} className="min-w-0">
                  <Reveal>
                    <div className="overflow-hidden rounded-2xl border-4 border-sea-deep bg-card p-5 shadow-lg md:p-8">
                      <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
                        <span className="font-display text-base text-foreground md:text-lg">
                          {t.sceneNames[index] ?? ''}
                        </span>
                        <span className="tnum rounded-full bg-sea-soft px-3 py-1 text-xs font-medium text-accent-dark">
                          {formatSceneNumber(index)} / {TOTAL_LABEL}
                        </span>
                      </div>
                      <TheaterScene scene={index} copy={t} reduced />
                    </div>
                  </Reveal>
                </li>
              ))}
            </ol>
          </div>
        ) : (
          <motion.div
            ref={cardRef}
            data-theater-window-card
            style={reduced ? undefined : { scale: windowScale }}
            className="overflow-hidden rounded-2xl border-4 border-sea-deep bg-card p-5 shadow-lg md:p-8"
          >
            <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
              <span className="font-display text-base text-foreground md:text-lg">
                {t.sceneNames[scene] ?? ''}
              </span>
              <span className="tnum rounded-full bg-sea-soft px-3 py-1 text-xs font-medium text-accent-dark">
                {formatSceneNumber(scene)} / {TOTAL_LABEL}
              </span>
            </div>
            <div
              key={`${scene}-${playback.run}`}
              role="group"
              aria-label={`${t.sceneAriaPrefix}${scene + 1}${t.sceneAriaSuffix}`}
              className={cn('theater-scene', paused && 'theater-paused')}
            >
              <TheaterScene scene={scene} copy={t} reduced={!started} paused={paused} />
            </div>
            <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-border/70 pt-5">
              <div
                className="flex items-center gap-1"
                role="group"
                aria-label={t.progressLabel}
              >
                {SCENE_INDICES.map((index: number) => (
                  <button
                    key={index}
                    type="button"
                    onClick={() => handleSelect(index)}
                    aria-label={`${t.sceneAriaPrefix}${index + 1}${t.sceneAriaSuffix}`}
                    aria-current={index === scene ? 'step' : undefined}
                    className="group flex h-9 min-w-9 items-center justify-center rounded-full px-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span
                      className={cn(
                        'block h-2.5 w-7 rounded-full transition-transform duration-[var(--dur-fast)] group-hover:bg-primary/60',
                        index === scene
                          ? 'scale-x-100 bg-primary'
                          : 'scale-x-[0.36] bg-primary/30',
                      )}
                    />
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={handleTogglePause}
                  aria-label={paused ? t.play : t.pause}
                  aria-pressed={paused}
                  className="rounded-full"
                >
                  {paused ? (
                    <Play className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Pause className="h-4 w-4" aria-hidden="true" />
                  )}
                  {paused ? t.play : t.pause}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={handleReplay}
                  aria-label={t.replay}
                  className="rounded-full"
                >
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  {t.replay}
                </Button>
              </div>
            </div>
          </motion.div>
        )}
      </div>
    </SectionShell>
  );
};

export default TheaterSection;
