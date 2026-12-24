import {
  Fragment,
  memo,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import { motion } from 'framer-motion';

import { ARCH_LAYERS } from '@/data/beidou';
import type { ArchLayer } from '@/data/beidou';
import {
  DURATION,
  EASE_OUT,
  useInViewOnce,
  useMotionTier,
  useScrollProgress,
} from '../motion';
import LayerPanel from './LayerPanel';
import SectionHeading from './SectionHeading';
import SectionShell from './SectionShell';
import { Sequence, SequenceItem } from './Sequence';

const DESKTOP_QUERY = '(min-width: 768px)';
const STACK_TILT_DEG = 15;
const LAYER_DEPTH_PX = 70;
const SPREAD_START = 0.1;
const SPREAD_END = 0.42;
const CENTER_INDEX = (ARCH_LAYERS.length - 1) / 2;

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

const smoothstep = (edge0: number, edge1: number, value: number): number => {
  const t = clamp01((value - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
};

const useIsDesktop = (): boolean => {
  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window === 'undefined'
      ? true
      : window.matchMedia(DESKTOP_QUERY).matches,
  );

  useEffect(() => {
    const media = window.matchMedia(DESKTOP_QUERY);
    const handleChange = (event: MediaQueryListEvent): void => {
      setIsDesktop(event.matches);
    };
    setIsDesktop(media.matches);
    media.addEventListener('change', handleChange);
    return () => media.removeEventListener('change', handleChange);
  }, []);

  return isDesktop;
};

interface LayerConnectorProps {
  index: number;
  reduced: boolean;
}

const LayerConnector = memo(({ index, reduced }: LayerConnectorProps) => (
  <div
    aria-hidden="true"
    className="relative flex flex-col items-center py-3"
  >
    <span className="h-7 w-px bg-gradient-to-b from-bd-border to-bd-accent" />
    <span className="my-1.5 size-1.5 rotate-45 border border-bd-accent bg-bd-bg" />
    <span className="h-7 w-px bg-gradient-to-b from-bd-accent to-transparent" />
    {!reduced && (
      <>
        <motion.span
          initial={{ opacity: 0, y: -8 }}
          whileInView={{ opacity: [0, 1, 0], y: [-8, 74] }}
          viewport={{ once: true, amount: 0.6 }}
          transition={{
            duration: DURATION.reveal,
            delay: index * 0.16,
            ease: EASE_OUT,
          }}
          className="pointer-events-none absolute left-1/2 top-0 size-1.5 -translate-x-1/2 rounded-full bg-bd-accent"
        />
        <motion.span
          initial={{ opacity: 0, y: -8 }}
          whileInView={{ opacity: [0, 1, 0], y: [-8, 74] }}
          viewport={{ once: true, amount: 0.6 }}
          transition={{
            duration: DURATION.reveal,
            delay: 0.24 + index * 0.16,
            ease: EASE_OUT,
          }}
          className="pointer-events-none absolute left-1/2 top-0 size-1 -translate-x-1/2 rounded-full bg-bd-accent-soft"
        />
      </>
    )}
  </div>
));

export default function ArchitectureSection() {
  const reduced = useMotionTier() === 'reduced';
  const isDesktop = useIsDesktop();
  const stageRef = useRef<HTMLDivElement>(null);
  const progress = useScrollProgress(stageRef);
  const [revealRef, seen] = useInViewOnce<HTMLDivElement>(0.12);

  const depthEnabled = !reduced && isDesktop;
  const spread = depthEnabled
    ? 1 - smoothstep(SPREAD_START, SPREAD_END, progress)
    : 0;

  const buildRowStyle = (depthIndex: number): CSSProperties => {
    if (spread <= 0.001) {
      return { transformStyle: 'preserve-3d' };
    }
    const z = (depthIndex - CENTER_INDEX) * LAYER_DEPTH_PX * spread;
    const tilt = STACK_TILT_DEG * spread;
    return {
      transformStyle: 'preserve-3d',
      transform: `translateZ(${z.toFixed(2)}px) rotateX(${tilt.toFixed(2)}deg)`,
      willChange: 'transform',
    };
  };

  return (
    <SectionShell
      id="architecture"
      labelledBy="beidou-architecture-title"
      index="04"
      name="架构"
    >
      <SectionHeading
        id="beidou-architecture-title"
        title="四层架构"
        description="接入层 → 服务层 → 治理层 → 存储层；PostgreSQL + pgvector、Node 22、Docker Compose，一个 app 容器加一个数据库即可自部署。"
      />

      <div
        ref={stageRef}
        className="relative mt-16"
        style={{ perspective: '1600px' }}
      >
        <div
          ref={revealRef}
          className="relative"
          style={{ transformStyle: 'preserve-3d' }}
        >
          {ARCH_LAYERS.map((layer: ArchLayer, index: number) => (
            <Fragment key={layer.id}>
              <div className="relative" style={buildRowStyle(index)}>
                <LayerPanel
                  layer={layer}
                  index={index}
                  seen={seen}
                  reduced={reduced}
                />
              </div>
              {index < ARCH_LAYERS.length - 1 && (
                <div className="relative" style={buildRowStyle(index + 0.5)}>
                  <LayerConnector index={index} reduced={reduced} />
                </div>
              )}
            </Fragment>
          ))}
        </div>
      </div>

      <Sequence stagger={0.05} className="mt-16">
        <SequenceItem variant="fade">
          <p className="text-center font-display text-sm tracking-[0.22em] text-bd-fg-muted">
            ACCESS → SERVICE → GOVERNANCE → STORAGE
          </p>
        </SequenceItem>
      </Sequence>
    </SectionShell>
  );
}
