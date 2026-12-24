import { useEffect, useRef, useState } from 'react';
import { loadDshState, type DshStateId } from './dsh';

export interface DshSpriteState {
  frames: string[];
  durationsMs: number[];
  loop: boolean;
}

interface UseDshSpriteOptions {
  state: DshStateId;
  active: boolean;
  load: boolean;
  playing: boolean;
  reduced: boolean;
  onComplete?: () => void;
}

export interface UseDshSpriteResult {
  src: string | null;
  frameIndex: number;
  error: boolean;
  loop: boolean;
}

const EMPTY_SPRITE: DshSpriteState = {
  frames: [],
  durationsMs: [],
  loop: true,
};

const frameCache: Map<string, Promise<string[]>> = new Map();

const preloadFrames = (state: DshStateId): Promise<string[]> => {
  const cached: Promise<string[]> | undefined = frameCache.get(state);
  if (cached) {
    return cached;
  }
  const promise: Promise<string[]> = loadDshState(state).then(
    (mod): Promise<string[]> => {
      const loads: Promise<void>[] = mod.frames.map(
        (src: string): Promise<void> =>
          new Promise<void>((resolve: () => void, reject: (error: Error) => void): void => {
            const img: HTMLImageElement = new window.Image();
            img.onload = (): void => resolve();
            img.onerror = (): void => reject(new Error(`Failed to load pixel frame: ${src}`));
            img.src = src;
          }),
      );
      const firstFrame: Promise<void> | undefined = loads[0];
      if (!firstFrame) {
        return Promise.resolve([]);
      }
      loads.slice(1).forEach((load: Promise<void>): void => {
        void load.catch((): void => undefined);
      });
      return firstFrame.then((): string[] => Array.from(mod.frames));
    },
  );
  promise.catch((): void => {
    frameCache.delete(state);
  });
  frameCache.set(state, promise);
  return promise;
};

export const preloadDshSprite = (state: DshStateId): Promise<string[]> =>
  preloadFrames(state);

export const useDshSprite = ({
  state,
  active,
  load,
  playing,
  reduced,
  onComplete,
}: UseDshSpriteOptions): UseDshSpriteResult => {
  const [sprite, setSprite] = useState<DshSpriteState>(EMPTY_SPRITE);
  const [frameIndex, setFrameIndex] = useState<number>(0);
  const [error, setError] = useState<boolean>(false);
  const onCompleteRef = useRef<(() => void) | undefined>(onComplete);

  useEffect((): void => {
    onCompleteRef.current = onComplete;
  }, [onComplete]);

  useEffect((): (() => void) | undefined => {
    if (!active || !load) {
      return undefined;
    }
    let cancelled: boolean = false;
    setError(false);
    setSprite((prev: DshSpriteState): DshSpriteState =>
      prev.frames.length > 0 ? prev : EMPTY_SPRITE,
    );
    Promise.all([loadDshState(state), preloadFrames(state)])
      .then(([mod, frames]: [Awaited<ReturnType<typeof loadDshState>>, string[]]): void => {
        if (cancelled) {
          return;
        }
        const nextSprite: DshSpriteState = {
          frames,
          durationsMs: Array.from(mod.durationsMs),
          loop: mod.loop,
        };
        setSprite(nextSprite);
        setFrameIndex(reduced ? Math.max(frames.length - 1, 0) : 0);
      })
      .catch((): void => {
        if (!cancelled) {
          setError(true);
          setSprite(EMPTY_SPRITE);
        }
      });
    return (): void => {
      cancelled = true;
    };
  }, [state, active, load, reduced]);

  useEffect((): (() => void) | undefined => {
    if (!active || reduced || !playing || sprite.frames.length === 0) {
      return undefined;
    }
    const duration: number = sprite.durationsMs[frameIndex] ?? 120;
    const timer: number = window.setTimeout((): void => {
      const next: number = frameIndex + 1;
      if (next < sprite.frames.length) {
        setFrameIndex(next);
      } else if (sprite.loop) {
        setFrameIndex(0);
      } else {
        onCompleteRef.current?.();
      }
    }, duration);
    return (): void => {
      window.clearTimeout(timer);
    };
  }, [active, reduced, playing, sprite, frameIndex]);

  return {
    src: sprite.frames[frameIndex] ?? null,
    frameIndex,
    error,
    loop: sprite.loop,
  };
};
