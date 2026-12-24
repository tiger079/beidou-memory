import React, { useEffect, useState } from 'react';
import { useInView } from '@client/src/hooks/useInView';
import { usePrefersReducedMotion } from '@client/src/hooks/usePrefersReducedMotion';

const COUNT_DURATION_MS: number = 1400;
const CELL_COUNT: number = 8;
const CELL_INDICES: number[] = Array.from(
  { length: CELL_COUNT },
  (_: unknown, i: number) => i,
);

interface PixelCounterProps {
  value: string;
  label: string;
}

interface ParsedCounterValue {
  target: number;
  suffix: string;
}

const parseNumeric = (value: string): ParsedCounterValue | null => {
  const trimmed: string = value.trim();
  const match: RegExpMatchArray | null = trimmed.match(
    /^(\d{1,3}(?:,\d{3})+|\d+)(\+)?$/,
  );
  if (!match) {
    return null;
  }
  return {
    target: Number((match[1] ?? '').replace(/,/g, '')),
    suffix: match[2] ?? '',
  };
};

const PixelCounter: React.FC<PixelCounterProps> = ({ value, label }) => {
  const reduced: boolean = usePrefersReducedMotion();
  const [ref, inView] = useInView<HTMLLIElement>(0.35);
  const parsed: ParsedCounterValue | null = parseNumeric(value);
  const target: number | null = parsed?.target ?? null;
  const suffix: string = parsed?.suffix ?? '';
  const [display, setDisplay] = useState<number>(
    target === null || reduced ? (target ?? 0) : 0,
  );
  const [progress, setProgress] = useState<number>(
    target === null || reduced ? 1 : 0,
  );

  useEffect((): (() => void) | undefined => {
    if (target === null) {
      setProgress(1);
      return undefined;
    }
    if (reduced) {
      setDisplay(target);
      setProgress(1);
      return undefined;
    }
    if (!inView) {
      return undefined;
    }
    let raf: number = 0;
    const start: number = performance.now();
    const tick = (now: number): void => {
      const ratio: number = Math.min(1, (now - start) / COUNT_DURATION_MS);
      const eased: number = 1 - Math.pow(1 - ratio, 3);
      setDisplay(Math.round(target * eased));
      setProgress(eased);
      if (ratio < 1) {
        raf = window.requestAnimationFrame(tick);
      } else {
        setDisplay(target);
        setProgress(1);
      }
    };
    raf = window.requestAnimationFrame(tick);
    return (): void => {
      window.cancelAnimationFrame(raf);
    };
  }, [inView, target, reduced]);

  const visibleText: string =
    target === null
      ? value
      : `${display.toLocaleString('en-US')}${suffix}`;
  const litCells: number = Math.round(progress * CELL_COUNT);

  return (
    <li
      ref={ref}
      className="pixel-counter-tile min-w-0"
      data-counter-done={progress >= 1 ? 'true' : 'false'}
    >
      <span className="sr-only">
        {value} {label}
      </span>
      <span
        aria-hidden="true"
        className="pixel-counter-value whitespace-nowrap"
      >
        {visibleText}
      </span>
      <span aria-hidden="true" className="pixel-counter-label">
        {label}
      </span>
      <span aria-hidden="true" className="pixel-cells">
        {CELL_INDICES.map((index: number) => (
          <span
            key={index}
            className={
              index < litCells ? 'pixel-cell is-on' : 'pixel-cell'
            }
          />
        ))}
      </span>
    </li>
  );
};

export default PixelCounter;
