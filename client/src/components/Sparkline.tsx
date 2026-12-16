import { useState } from 'react';
import { useTranslation } from 'react-i18next';

export interface SparklineSeries {
  values: number[];
  tone: 'accent' | 'muted';
}

export interface SparklineProps {
  series: SparklineSeries[];
  width?: number;
  height?: number;
  className?: string;
  /** 用于 tooltip 的日期标签，与每个 series.values 一一对应 */
  labels?: string[];
}

const DEFAULT_WIDTH = 120;
const DEFAULT_HEIGHT = 24;
const PAD = 2;

const TONE_STROKE: Record<SparklineSeries['tone'], string> = {
  accent: 'var(--bd-accent)',
  muted: 'var(--bd-fg-muted)',
};

const TONE_END_OPACITY: Record<SparklineSeries['tone'], number> = {
  accent: 1,
  muted: 0.55,
};

const TRANSITION = 'opacity 150ms var(--bd-ease), transform 150ms var(--bd-ease)';

interface Point {
  x: number;
  y: number;
}

function buildPoints(
  values: number[],
  width: number,
  height: number,
  min: number,
  max: number,
): Point[] {
  const count = values.length;
  if (count === 0) return [];
  const innerWidth = width - PAD * 2;
  const innerHeight = height - PAD * 2;
  const span = max - min;
  return values.map((value: number, index: number) => {
    const x =
      count === 1
        ? width / 2
        : PAD + (index / (count - 1)) * innerWidth;
    const y =
      span === 0
        ? height / 2
        : height - PAD - ((value - min) / span) * innerHeight;
    return { x, y };
  });
}

function toPath(points: Point[]): string {
  if (points.length === 0) return '';
  const [first, ...rest] = points;
  const head = `M ${first.x.toFixed(2)} ${first.y.toFixed(2)}`;
  const tail = rest
    .map((point: Point) => `L ${point.x.toFixed(2)} ${point.y.toFixed(2)}`)
    .join(' ');
  return tail ? `${head} ${tail}` : head;
}

export const Sparkline = ({
  series,
  width = DEFAULT_WIDTH,
  height = DEFAULT_HEIGHT,
  className,
  labels,
}: SparklineProps) => {
  const { t } = useTranslation('common');
  const [active, setActive] = useState<boolean>(false);

  const allValues: number[] = series.reduce(
    (acc: number[], item: SparklineSeries) => acc.concat(item.values),
    [],
  );
  const min = allValues.length > 0 ? Math.min(...allValues) : 0;
  const max = allValues.length > 0 ? Math.max(...allValues) : 0;

  const pointCount = series.reduce(
    (acc: number, item: SparklineSeries) => Math.max(acc, item.values.length),
    0,
  );
  const lastLabel =
    labels && labels.length > 0 ? labels[labels.length - 1] : undefined;
  const lastValues: number[] = series
    .filter((item: SparklineSeries) => item.values.length > 0)
    .map((item: SparklineSeries) => item.values[item.values.length - 1]);

  return (
    <div
      role="img"
      aria-label={t('sparklineAria', { count: pointCount })}
      tabIndex={0}
      className={className}
      style={{ position: 'relative', display: 'inline-block', outline: 'none' }}
      onMouseEnter={() => setActive(true)}
      onMouseLeave={() => setActive(false)}
      onFocus={() => setActive(true)}
      onBlur={() => setActive(false)}
    >
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        fill="none"
        aria-hidden="true"
        style={{ display: 'block' }}
      >
        {series.map((item: SparklineSeries, index: number) => {
          const points: Point[] = buildPoints(
            item.values,
            width,
            height,
            min,
            max,
          );
          const last: Point | undefined = points[points.length - 1];
          return (
            <g key={`${item.tone}-${index}`}>
              <path
                d={toPath(points)}
                fill="none"
                stroke={TONE_STROKE[item.tone]}
                strokeWidth={1.5}
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity={item.tone === 'accent' ? 1 : 0.55}
              />
              {last ? (
                <circle
                  cx={last.x}
                  cy={last.y}
                  r={2}
                  fill={TONE_STROKE[item.tone]}
                  opacity={active ? TONE_END_OPACITY[item.tone] : 0}
                  style={{ transition: TRANSITION }}
                />
              ) : null}
            </g>
          );
        })}
      </svg>
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          top: 0,
          right: 0,
          pointerEvents: 'none',
          fontFamily: 'var(--font-mono, ui-monospace, monospace)',
          fontSize: 11,
          lineHeight: '14px',
          color: 'var(--bd-fg-muted)',
          whiteSpace: 'nowrap',
          opacity: active ? 1 : 0,
          transform: active ? 'translateY(0)' : 'translateY(2px)',
          transition: TRANSITION,
        }}
      >
        {lastLabel ? `${lastLabel} · ` : ''}
        {lastValues.join(' / ')}
      </div>
    </div>
  );
};

export default Sparkline;
