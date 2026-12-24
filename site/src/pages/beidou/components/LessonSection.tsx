import { motion, type Transition, type Variants } from 'framer-motion';
import { ArrowRight, BookOpenCheck, CircleAlert } from 'lucide-react';
import { useRef, type PointerEvent, type ReactNode } from 'react';

import { cn } from '@/lib/utils';
import { DURATION, EASE_OUT, useInViewOnce, useMotionTier } from '../motion';
import SectionHeading from './SectionHeading';
import SectionShell from './SectionShell';
import { Sequence, SequenceItem } from './Sequence';
import Ticker from './Ticker';

const CONTRACT_STEPS = ['先召回', '消化成带来源的结论', '再注入'];

type SweepTag = 'div' | 'li' | 'article';

interface SweepRowProps {
  as?: SweepTag;
  className?: string;
  children: ReactNode;
}

function SweepRow({ as = 'div', className, children }: SweepRowProps) {
  const reduced = useMotionTier() === 'reduced';
  const glowRef = useRef<HTMLSpanElement>(null);

  const variants: Variants = reduced
    ? {
        hidden: { opacity: 0 },
        visible: {
          opacity: 1,
          transition: { duration: 0.18, ease: 'easeOut' },
        },
      }
    : {
        hidden: { opacity: 0, clipPath: 'inset(0px 0px 100% 0px)' },
        visible: {
          opacity: 1,
          clipPath: 'inset(-8px -8px 0px -8px)',
          transition: { duration: DURATION.reveal, ease: EASE_OUT },
        },
      };

  const handlePointerMove = (event: PointerEvent<HTMLElement>): void => {
    if (reduced) return;
    const glow = glowRef.current;
    if (!glow) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    glow.style.backgroundImage = `radial-gradient(220px circle at ${x.toFixed(0)}px ${y.toFixed(0)}px, var(--bd-veil-16), transparent 72%)`;
    glow.style.opacity = '1';
  };

  const handlePointerLeave = (): void => {
    const glow = glowRef.current;
    if (glow) glow.style.opacity = '0';
  };

  const content = (
    <>
      {children}
      <span
        ref={glowRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-300"
      />
    </>
  );

  const rowClassName = cn('relative', className);

  if (as === 'li') {
    return (
      <motion.li
        variants={variants}
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
        className={rowClassName}
      >
        {content}
      </motion.li>
    );
  }

  if (as === 'article') {
    return (
      <motion.article
        variants={variants}
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
        className={rowClassName}
      >
        {content}
      </motion.article>
    );
  }

  return (
    <motion.div
      variants={variants}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className={rowClassName}
    >
      {content}
    </motion.div>
  );
}

function LessonDustScene() {
  const reduced = useMotionTier() === 'reduced';
  const [sceneRef, seen] = useInViewOnce<HTMLDivElement>(0.2);
  const ticks = Array.from({ length: 17 }, (_, index) => ({
    x: 40 + index * 20,
    major: index % 4 === 0,
  }));
  const hiddenStroke = {
    pathLength: reduced ? 1 : 0,
    opacity: 0,
  };
  const shownStroke = {
    pathLength: 1,
    opacity: 1,
  };
  const strokeProps = {
    initial: hiddenStroke,
    animate: seen ? shownStroke : hiddenStroke,
  };
  const fillProps = {
    initial: { opacity: 0 },
    animate: seen ? { opacity: 1 } : { opacity: 0 },
  };
  const sceneTransition = (duration: number, delay: number): Transition =>
    reduced
      ? { duration: 0.18, ease: 'easeOut' }
      : { duration, delay, ease: EASE_OUT };

  return (
    <div
      ref={sceneRef}
      className="bd-panel-inset relative mt-8 h-36 overflow-hidden rounded-xl md:h-40"
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 400 140"
        preserveAspectRatio="xMidYMid slice"
        className="h-full w-full"
      >
        {ticks.map((tick, index) => (
          <motion.line
            key={tick.x}
            x1={tick.x}
            x2={tick.x}
            y1={tick.major ? 108 : 114}
            y2={122}
            className="stroke-bd-border"
            strokeWidth="1"
            {...strokeProps}
            transition={sceneTransition(0.5, 0.1 + index * 0.025)}
          />
        ))}
        <motion.line
          x1="30"
          x2="370"
          y1="122"
          y2="122"
          className="stroke-bd-border"
          strokeWidth="1"
          {...strokeProps}
          transition={sceneTransition(0.9, 0.05)}
        />

        <motion.polyline
          points="72,70 84,34 128,26 148,62"
          className="fill-none stroke-bd-border"
          strokeWidth="1"
          strokeLinejoin="round"
          {...strokeProps}
          transition={sceneTransition(0.9, 0.25)}
        />
        <motion.g
          className="fill-bd-fg-muted"
          {...fillProps}
          transition={sceneTransition(0.5, 0.5)}
        >
          <circle cx="72" cy="70" r="1.6" />
          <circle cx="84" cy="34" r="1.8" />
          <circle cx="128" cy="26" r="1.4" />
          <circle cx="148" cy="62" r="1.6" />
        </motion.g>
        <motion.circle
          cx="108"
          cy="46"
          r="15"
          className="fill-none stroke-bd-border"
          strokeWidth="1"
          {...strokeProps}
          transition={sceneTransition(0.9, 0.45)}
        />
        <motion.circle
          cx="108"
          cy="46"
          r="8"
          className="fill-none stroke-bd-fg-muted"
          strokeWidth="1"
          {...strokeProps}
          transition={sceneTransition(0.8, 0.58)}
        />
        <motion.path
          d="M108 39 L109.3 44.7 L115 46 L109.3 47.3 L108 53 L106.7 47.3 L101 46 L106.7 44.7 Z"
          className="fill-bd-fg-muted"
          {...fillProps}
          transition={sceneTransition(0.5, 0.72)}
        />

        <motion.path
          d="M124 52 C 170 72 240 66 286 80"
          className="fill-none stroke-bd-border"
          strokeWidth="1"
          {...strokeProps}
          transition={sceneTransition(1.1, 0.55)}
        />
        <motion.g
          className="fill-bd-veil-24"
          {...fillProps}
          transition={sceneTransition(0.7, 0.85)}
        >
          <circle cx="184" cy="32" r="1.2" />
          <circle cx="206" cy="54" r="1.5" />
          <circle cx="234" cy="24" r="1.2" />
          <circle cx="252" cy="64" r="1.4" />
          <circle cx="228" cy="96" r="1.2" />
          <circle cx="272" cy="34" r="1.3" />
          <circle cx="330" cy="54" r="1.2" />
          <circle cx="336" cy="100" r="1.5" />
          <circle cx="168" cy="80" r="1.2" />
          <circle cx="340" cy="22" r="1.2" />
        </motion.g>
        <motion.circle
          cx="304"
          cy="84"
          r="17"
          className="fill-none stroke-bd-border"
          strokeWidth="1"
          {...strokeProps}
          transition={sceneTransition(0.9, 0.75)}
        />
        <motion.circle
          cx="304"
          cy="84"
          r="9"
          className="fill-none stroke-bd-accent"
          strokeWidth="1"
          {...strokeProps}
          transition={sceneTransition(0.8, 0.9)}
        />
        <motion.path
          d="M304 76.5 L305.4 82.6 L311.5 84 L305.4 85.4 L304 91.5 L302.6 85.4 L296.5 84 L302.6 82.6 Z"
          className="fill-bd-accent"
          {...fillProps}
          transition={sceneTransition(0.5, 1.0)}
        />
      </svg>
    </div>
  );
}

export default function LessonSection() {
  const reduced = useMotionTier() === 'reduced';

  return (
    <SectionShell
      id="lesson"
      labelledBy="beidou-lesson-title"
      index="08"
      name="教训"
      className="border-y border-bd-border"
    >
      <SectionHeading
        id="beidou-lesson-title"
        title="记忆不是注入得越多越好"
        description="头部开源记忆项目官方公开的实测：把记忆碎片盲目注入，任务效果反而下降。"
      />

      <Sequence
        className="mt-14 grid gap-10 lg:grid-cols-2 lg:gap-12"
        stagger={0.07}
      >
        <SequenceItem className="min-w-0">
          <div className="flex items-center gap-2 text-xs text-bd-fg-muted">
            <CircleAlert
              size={14}
              aria-hidden="true"
              className="shrink-0 text-bd-accent"
            />
            反例 · 官方公开的实测教训
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2">
            <span className="font-display text-5xl font-semibold leading-none tabular-nums text-bd-fg-muted line-through decoration-bd-border md:text-6xl">
              <Ticker value="1.06" />
            </span>
            <ArrowRight
              size={24}
              aria-hidden="true"
              className="text-bd-fg-muted"
            />
            <span className="font-display text-5xl font-semibold leading-none tabular-nums text-bd-accent md:text-6xl">
              <Ticker value="0.97" />
            </span>
          </div>
          <p className="mt-4 text-sm leading-6 text-bd-fg-muted">
            把记忆碎片盲目注入上下文，任务效果下降。
          </p>

          <LessonDustScene />

          <Sequence className="mt-8" stagger={0.08}>
            <dl className="divide-y divide-bd-border border-y border-bd-border">
              <SweepRow as="div" className="py-3.5">
                <div className="flex items-baseline justify-between gap-4 text-sm text-bd-fg-muted">
                  <dt>注入前</dt>
                  <dd className="font-display text-base tabular-nums text-bd-fg">
                    <Ticker value="1.06" />
                  </dd>
                </div>
                <div
                  aria-hidden="true"
                  className="mt-2 h-1.5 rounded-full bg-bd-veil-08"
                >
                  {reduced ? (
                    <div className="h-full w-full rounded-full bg-bd-veil-24" />
                  ) : (
                    <motion.div
                      className="h-full w-full origin-left rounded-full bg-bd-veil-24"
                      initial={{ scaleX: 0 }}
                      whileInView={{ scaleX: 1 }}
                      viewport={{ once: true, amount: 0 }}
                      transition={{
                        duration: DURATION.reveal,
                        ease: EASE_OUT,
                      }}
                    />
                  )}
                </div>
              </SweepRow>
              <SweepRow as="div" className="py-3.5">
                <div className="flex items-baseline justify-between gap-4 text-sm text-bd-fg-muted">
                  <dt>盲目注入后</dt>
                  <dd className="font-display text-base tabular-nums text-bd-accent">
                    <Ticker value="0.97" />
                  </dd>
                </div>
                <div
                  aria-hidden="true"
                  className="mt-2 h-1.5 rounded-full bg-bd-veil-08"
                >
                  {reduced ? (
                    <div className="h-full w-[91.5%] rounded-full bg-bd-accent" />
                  ) : (
                    <motion.div
                      className="h-full w-[91.5%] origin-left rounded-full bg-bd-accent"
                      initial={{ scaleX: 0 }}
                      whileInView={{ scaleX: 1 }}
                      viewport={{ once: true, amount: 0 }}
                      transition={{
                        duration: DURATION.reveal,
                        delay: 0.12,
                        ease: EASE_OUT,
                      }}
                    />
                  )}
                </div>
              </SweepRow>
            </dl>
          </Sequence>

          <p className="mt-5 text-xs leading-5 text-bd-fg-muted">
            数据引自该项目官方公开资料，属公开资料转引。
          </p>
        </SequenceItem>

        <SequenceItem className="min-w-0 lg:border-l lg:border-bd-border lg:pl-12">
          <div className="flex items-center gap-2 text-xs text-bd-fg-muted">
            <BookOpenCheck
              size={14}
              aria-hidden="true"
              className="shrink-0 text-bd-accent"
            />
            规范 · 写进接入契约
          </div>

          <Sequence className="mt-6" stagger={0.07}>
            <ol className="divide-y divide-bd-border border-y border-bd-border">
              {CONTRACT_STEPS.map((step: string, index: number) => (
                <SweepRow
                  key={step}
                  as="li"
                  className="flex items-baseline gap-4 py-4"
                >
                  <span className="w-10 shrink-0 font-display text-2xl leading-none tabular-nums text-bd-accent-soft">
                    0<Ticker value={String(index + 1)} />
                  </span>
                  <span className="text-base text-bd-fg">{step}</span>
                </SweepRow>
              ))}
            </ol>
          </Sequence>

          <p className="mt-6 text-sm leading-7 text-bd-fg-muted">
            每个接入方默认遵守——不必各自再踩一遍坑。
          </p>
          <p className="mt-3 text-xs leading-5 text-bd-fg-muted">
            我们自己的接入验收套件会检查这条顺序。
          </p>
        </SequenceItem>
      </Sequence>
    </SectionShell>
  );
}
