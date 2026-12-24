import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useMascotMode } from './MascotModeContext';
import { useDshSprite } from './useDshSprite';
import type { DshStateId } from './dsh';
import frontImg from '../../assets/whale-girl/whale-front.webp';
import avatarImg from '../../assets/whale-girl/avatar.webp';
import smileImg from '../../assets/whale-girl/expr-smile.webp';
import calmImg from '../../assets/whale-girl/expr-calm.webp';
import surprisedImg from '../../assets/whale-girl/expr-surprised.webp';
import shyImg from '../../assets/whale-girl/expr-shy.webp';
import closedSmileImg from '../../assets/whale-girl/expr-closed-smile.webp';
import { Image } from '@client/src/components/ui/image';
import { useLanguage } from '@client/src/i18n/LanguageContext';
import type { Lang } from '@client/src/i18n/lang';
import { usePrefersReducedMotion } from '@client/src/hooks/usePrefersReducedMotion';
import { useVisible } from '@client/src/hooks/useVisible';

export type WhaleMood =
  | 'welcome'
  | 'remember'
  | 'think'
  | 'happy'
  | 'surprised';

export type WhaleMascotVariant = 'portrait' | 'figure' | 'avatar';

interface MaskAsset {
  src: string;
  width: number;
  height: number;
}

const FIGURE_ASSET: MaskAsset = { src: frontImg, width: 862, height: 1500 };
const AVATAR_ASSET: MaskAsset = { src: avatarImg, width: 320, height: 320 };

const MOOD_ASSETS: Record<WhaleMood, MaskAsset> = {
  welcome: { src: smileImg, width: 408, height: 547 },
  remember: { src: shyImg, width: 432, height: 450 },
  think: { src: calmImg, width: 452, height: 495 },
  happy: { src: closedSmileImg, width: 428, height: 521 },
  surprised: { src: surprisedImg, width: 420, height: 534 },
};

const MOOD_PIXEL_STATES: Record<WhaleMood, DshStateId> = {
  welcome: 'waving',
  remember: 'listening',
  think: 'noting',
  happy: 'mood-happy',
  surprised: 'mood-surprised',
};

const BLINK_MIN_MS: number = 4000;
const BLINK_MAX_MS: number = 6000;
const BLINK_CLOSED_MS: number = 120;
const ONE_SHOT_HAPPY_MS: number = 300;
const PIXEL_SCAN_MS: number = 650;

const TOGGLE_LABELS: Record<Lang, { pause: string; play: string }> = {
  zh: { pause: '暂停吉祥物动效', play: '播放吉祥物动效' },
  en: { pause: 'Pause mascot motion', play: 'Play mascot motion' },
};

interface MascotFallbackProps {
  label: string;
  className?: string;
  style?: React.CSSProperties;
}

const MascotFallback: React.FC<MascotFallbackProps> = ({
  label,
  className,
  style,
}) => (
  <span
    role="img"
    aria-label={label}
    title={label}
    className={cn(
      'flex items-center justify-center overflow-hidden rounded-lg bg-muted/40 p-1 text-center text-[10px] leading-tight text-muted-foreground',
      className,
    )}
    style={style}
  >
    <span aria-hidden="true" className="line-clamp-3 break-words">
      {label}
    </span>
  </span>
);

interface WhaleMascotProps {
  mood?: WhaleMood;
  size?: number;
  animated?: boolean;
  label: string;
  className?: string;
  variant?: WhaleMascotVariant;
  priority?: boolean;
  interactive?: boolean;
  motionToggle?: boolean;
  pokeKey?: number;
  pixelState?: DshStateId;
  paused?: boolean;
}

type OneShotKind = 'happy' | 'blink';

const WhaleMascot: React.FC<WhaleMascotProps> = ({
  mood = 'welcome',
  size = 240,
  animated = true,
  label,
  className,
  variant = 'portrait',
  priority = false,
  interactive,
  motionToggle = true,
  pokeKey = 0,
  pixelState,
  paused = false,
}) => {
  const { lang } = useLanguage();
  const { pixel } = useMascotMode();
  const reduced: boolean = usePrefersReducedMotion();
  const [rootRef, visible] = useVisible<HTMLDivElement>(priority);
  const [failed, setFailed] = useState<boolean>(false);
  const [userPaused, setUserPaused] = useState<boolean>(false);
  const [blinking, setBlinking] = useState<boolean>(false);
  const [oneShot, setOneShot] = useState<OneShotKind | null>(null);
  const [transientPixel, setTransientPixel] = useState<DshStateId | null>(null);
  const [frameFailed, setFrameFailed] = useState<boolean>(false);
  const [scanning, setScanning] = useState<boolean>(false);
  const [scanTick, setScanTick] = useState<number>(0);
  const [modeSwitching, setModeSwitching] = useState<boolean>(false);
  const oneShotTimerRef = useRef<number | null>(null);
  const transientTimerRef = useRef<number | null>(null);
  const scanTimerRef = useRef<number | null>(null);
  const modeTimerRef = useRef<number | null>(null);
  const prevPokeRef = useRef<number>(pokeKey);
  const prevPixelRef = useRef<boolean>(pixel);
  const basePixelState: DshStateId = pixelState ?? MOOD_PIXEL_STATES[mood];
  const prevPixelStateRef = useRef<DshStateId>(basePixelState);
  const activePixelState: DshStateId = transientPixel ?? basePixelState;
  const clickable: boolean = interactive ?? variant !== 'avatar';
  const animating: boolean = animated && !reduced && !failed;
  const pixelPlaying: boolean = animating && visible && !userPaused && !paused;
  const dsh = useDshSprite({
    state: activePixelState,
    active: pixel,
    load: visible || priority,
    playing: pixelPlaying,
    reduced,
    onComplete: (): void => {
      if (transientTimerRef.current !== null) {
        window.clearTimeout(transientTimerRef.current);
        transientTimerRef.current = null;
      }
      setTransientPixel(null);
    },
  });
  const pixelFailed: boolean = pixel && (dsh.error || frameFailed);
  const pixelSrc: string | null = dsh.src;

  const clearTransient = useCallback((): void => {
    if (transientTimerRef.current !== null) {
      window.clearTimeout(transientTimerRef.current);
      transientTimerRef.current = null;
    }
    setTransientPixel(null);
  }, []);

  useEffect((): (() => void) => {
    return (): void => {
      if (oneShotTimerRef.current !== null) {
        window.clearTimeout(oneShotTimerRef.current);
      }
      if (transientTimerRef.current !== null) {
        window.clearTimeout(transientTimerRef.current);
      }
      if (scanTimerRef.current !== null) {
        window.clearTimeout(scanTimerRef.current);
      }
      if (modeTimerRef.current !== null) {
        window.clearTimeout(modeTimerRef.current);
      }
    };
  }, []);

  useEffect((): void => {
    clearTransient();
    setFrameFailed(false);
  }, [basePixelState, pixel, clearTransient]);

  const runOneShot = useCallback(
    (kind: OneShotKind): void => {
      if (reduced || failed) {
        return;
      }
      if (kind === 'blink' && variant !== 'portrait') {
        return;
      }
      if (oneShotTimerRef.current !== null) {
        window.clearTimeout(oneShotTimerRef.current);
      }
      setOneShot(kind);
      const duration: number =
        kind === 'blink' ? BLINK_CLOSED_MS : ONE_SHOT_HAPPY_MS;
      oneShotTimerRef.current = window.setTimeout((): void => {
        setOneShot(null);
        oneShotTimerRef.current = null;
      }, duration);
    },
    [reduced, failed, variant],
  );

  const triggerPixelJump = useCallback((): void => {
    if (!pixel || reduced || failed || userPaused || paused) {
      return;
    }
    setTransientPixel('jumping');
    if (transientTimerRef.current !== null) {
      window.clearTimeout(transientTimerRef.current);
    }
    transientTimerRef.current = window.setTimeout((): void => {
      setTransientPixel(null);
      transientTimerRef.current = null;
    }, 3000);
  }, [pixel, reduced, failed, userPaused, paused]);

  useEffect((): void => {
    if (pokeKey === prevPokeRef.current) {
      return;
    }
    prevPokeRef.current = pokeKey;
    if (pokeKey > 0) {
      if (pixel) {
        triggerPixelJump();
      } else {
        runOneShot('happy');
      }
    }
  }, [pokeKey, pixel, triggerPixelJump, runOneShot]);

  useEffect((): void => {
    if (prevPixelRef.current === pixel) {
      return;
    }
    prevPixelRef.current = pixel;
    if (!reduced) {
      setModeSwitching(true);
      if (modeTimerRef.current !== null) {
        window.clearTimeout(modeTimerRef.current);
      }
      modeTimerRef.current = window.setTimeout((): void => {
        setModeSwitching(false);
        modeTimerRef.current = null;
      }, PIXEL_SCAN_MS);
    }
  }, [pixel, reduced]);

  useEffect((): void => {
    if (!pixel) {
      prevPixelStateRef.current = activePixelState;
      return;
    }
    if (prevPixelStateRef.current === activePixelState) {
      return;
    }
    prevPixelStateRef.current = activePixelState;
    if (reduced) {
      return;
    }
    setScanTick((tick: number): number => tick + 1);
    setScanning(true);
    if (scanTimerRef.current !== null) {
      window.clearTimeout(scanTimerRef.current);
    }
    scanTimerRef.current = window.setTimeout((): void => {
      setScanning(false);
      scanTimerRef.current = null;
    }, PIXEL_SCAN_MS);
  }, [activePixelState, pixel, reduced]);

  useEffect((): void => {
    if (!animated || reduced) {
      return;
    }
    const preload: HTMLImageElement = new window.Image();
    preload.src = pixel ? dsh.src ?? '' : MOOD_ASSETS.happy.src;
  }, [animated, reduced, pixel, dsh.src]);

  useEffect((): (() => void) | undefined => {
    if (
      !animating ||
      pixel ||
      !visible ||
      userPaused ||
      paused ||
      variant !== 'portrait' ||
      failed ||
      oneShot !== null
    ) {
      setBlinking(false);
      return undefined;
    }
    let cancelled: boolean = false;
    let blinkTimer: number | null = null;
    let closeTimer: number | null = null;
    const schedule = (): void => {
      const delay: number =
        BLINK_MIN_MS + Math.random() * (BLINK_MAX_MS - BLINK_MIN_MS);
      blinkTimer = window.setTimeout((): void => {
        if (cancelled) {
          return;
        }
        setBlinking(true);
        closeTimer = window.setTimeout((): void => {
          if (cancelled) {
            return;
          }
          setBlinking(false);
          schedule();
        }, BLINK_CLOSED_MS);
      }, delay);
    };
    schedule();
    return (): void => {
      cancelled = true;
      if (blinkTimer !== null) {
        window.clearTimeout(blinkTimer);
      }
      if (closeTimer !== null) {
        window.clearTimeout(closeTimer);
      }
    };
  }, [
    animating,
    pixel,
    visible,
    userPaused,
    paused,
    variant,
    failed,
    oneShot,
  ]);

  const handlePoke = useCallback((): void => {
    if (pixel) {
      triggerPixelJump();
      return;
    }
    runOneShot('happy');
  }, [pixel, triggerPixelJump, runOneShot]);

  const handlePointerNear = useCallback((): void => {
    if (!animating) {
      return;
    }
    if (pixel) {
      if (variant === 'figure' && transientPixel === null) {
        triggerPixelJump();
      }
      return;
    }
    runOneShot(variant === 'portrait' ? 'blink' : 'happy');
  }, [
    animating,
    pixel,
    variant,
    transientPixel,
    triggerPixelJump,
    runOneShot,
  ]);

  const handleToggleMotion = useCallback(
    (event: React.MouseEvent<HTMLButtonElement>): void => {
      event.stopPropagation();
      setUserPaused((prev: boolean) => !prev);
    },
    [],
  );

  if (failed) {
    return (
      <MascotFallback
        label={label}
        className={cn(variant === 'avatar' && 'rounded-full', className)}
        style={
          variant === 'avatar'
            ? { width: 64, height: 64 }
            : { width: size, height: size }
        }
      />
    );
  }

  const effectiveMood: WhaleMood =
    oneShot === 'happy' || (oneShot === 'blink' || blinking)
      ? 'happy'
      : mood;
  const asset: MaskAsset =
    variant === 'figure'
      ? FIGURE_ASSET
      : variant === 'avatar'
        ? AVATAR_ASSET
        : MOOD_ASSETS[effectiveMood];

  const rootStyle: React.CSSProperties | undefined = pixel
    ? variant === 'figure'
      ? { width: 'var(--mascot-pixel-figure-w)' }
      : variant === 'avatar'
        ? { width: 64 }
        : { width: 192 }
    : undefined;
  const hdImgStyle: React.CSSProperties =
    variant === 'figure'
      ? {
          width: '100%',
          height: 'auto',
          backgroundImage: 'none',
          backgroundColor: 'transparent',
        }
      : {
          width: size,
          height: size,
          backgroundImage: 'none',
          backgroundColor: 'transparent',
        };
  const labels = TOGGLE_LABELS[lang];
  const showToggle: boolean =
    animating && variant !== 'avatar' && motionToggle;
  const cssLooping: boolean =
    !pixel && animating && visible && !userPaused && !paused;

  const hdImageNode: React.ReactNode = (
    <Image
      src={asset.src}
      alt={label}
      width={asset.width}
      height={asset.height}
      loading={priority ? 'eager' : 'lazy'}
      decoding="async"
      fetchPriority={priority ? 'high' : 'auto'}
      onError={() => setFailed(true)}
      draggable={false}
      className={cn(
        'mascot-img select-none object-contain',
        variant === 'avatar' && 'mascot-img--avatar',
        clickable && 'mascot-img--interactive',
        oneShot === 'happy' && 'mascot-poke',
      )}
      style={hdImgStyle}
    />
  );

  const pixelImageNode: React.ReactNode = (
    <span
      className={cn(
        'mascot-pixel-mask',
        variant === 'avatar'
          ? 'mascot-pixel-mask--avatar'
          : 'mascot-pixel-mask--card',
      )}
    >
      {pixelFailed ? (
        <MascotFallback label={label} className="h-full w-full" />
      ) : pixelSrc ? (
        <Image
          key={activePixelState}
          src={pixelSrc}
          alt={label}
          width={192}
          height={208}
          loading={priority ? 'eager' : 'lazy'}
          decoding="async"
          fetchPriority={priority ? 'high' : 'auto'}
          onError={() => setFrameFailed(true)}
          draggable={false}
          className={cn(
            'mascot-img mascot-img--pixel mascot-pixel-enter',
            clickable && 'mascot-img--interactive',
          )}
          style={{
            backgroundImage: 'none',
            backgroundColor: 'transparent',
          }}
        />
      ) : (
        <span
          role="img"
          aria-label={label}
          className="mascot-pixel-placeholder"
        />
      )}
      {scanning ? (
        <span
          key={scanTick}
          aria-hidden="true"
          className="mascot-pixel-scan"
        />
      ) : null}
    </span>
  );

  const motionState: string = animating
    ? userPaused || paused
      ? 'paused'
      : visible
        ? 'running'
        : 'offscreen'
    : 'static';

  return (
    <div
      ref={rootRef}
      className={cn(
        'mascot-root',
        pixel && 'mascot-root--pixel-mask',
        pixel && variant === 'figure' && 'mascot-root--pixel-figure',
        modeSwitching && 'mascot-switching',
        className,
      )}
      style={rootStyle}
      data-mascot-state={
        pixel
          ? activePixelState
          : oneShot ?? (blinking ? 'blink' : 'idle')
      }
      data-mascot-pixel-state={pixel ? activePixelState : undefined}
      data-mascot-frame={pixel ? dsh.frameIndex : undefined}
      data-mascot-mode={pixel ? 'pixel' : 'hd'}
      data-mascot-motion={motionState}
      onPointerEnter={handlePointerNear}
    >
      <div
        className={cn(
          'mascot-motion',
          cssLooping && 'is-looping',
          animating && (!visible || userPaused || paused) && 'is-paused',
        )}
      >
        <div className="mascot-sway">
          {clickable ? (
            <button
              type="button"
              onClick={handlePoke}
              className="mascot-click inline-flex max-w-full cursor-pointer items-center justify-center border-0 bg-transparent p-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              {pixel ? pixelImageNode : hdImageNode}
            </button>
          ) : pixel ? (
            pixelImageNode
          ) : (
            hdImageNode
          )}
        </div>
      </div>
      {showToggle ? (
        <button
          type="button"
          className="mascot-motion-toggle"
          onClick={handleToggleMotion}
          aria-label={userPaused ? labels.play : labels.pause}
          title={userPaused ? labels.play : labels.pause}
        >
          {userPaused ? (
            <Play size={12} aria-hidden="true" />
          ) : (
            <Pause size={12} aria-hidden="true" />
          )}
        </button>
      ) : null}
    </div>
  );
};

export default WhaleMascot;
