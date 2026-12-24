import { motion, type Variants } from 'framer-motion';
import { useRef, type PointerEvent, type ReactNode } from 'react';

import {
  adopterPoints,
  dataMetrics,
  qualityMetrics,
  tableGroups,
  timeline,
  type AdopterPoint,
  type DataMetric,
  type TableGroup,
  type TimelineItem,
} from '@/data/beidou';
import { cn } from '@/lib/utils';
import {
  DURATION,
  EASE_OUT,
  useMotionTier,
  useScrollProgress,
} from '../motion';
import SectionHeading from './SectionHeading';
import SectionShell from './SectionShell';
import { Sequence } from './Sequence';
import Ticker from './Ticker';

const LEDGER_ROW =
  'grid gap-1 border-b border-bd-border md:grid-cols-[14rem_minmax(0,1fr)] md:items-baseline md:gap-8';

const NUMERIC_SPLIT = /(\d[\d,]*(?:\.\d+)?)/g;
const NUMERIC_TOKEN = /^\d[\d,]*(?:\.\d+)?$/;

interface HairlineProps {
  className?: string;
  delay?: number;
}

function Hairline({ className, delay = 0 }: HairlineProps) {
  const reduced = useMotionTier() === 'reduced';
  return (
    <motion.div
      aria-hidden="true"
      initial={reduced ? { opacity: 0 } : { scaleX: 0, opacity: 0 }}
      whileInView={reduced ? { opacity: 1 } : { scaleX: 1, opacity: 1 }}
      viewport={{ once: true, amount: 0 }}
      transition={
        reduced
          ? { duration: 0.18, ease: 'easeOut' }
          : { duration: DURATION.reveal, delay, ease: EASE_OUT }
      }
      className={cn('h-px origin-left bg-bd-border', className)}
    />
  );
}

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

interface MetricValueProps {
  value: string;
}

function MetricValue({ value }: MetricValueProps) {
  const parts: string[] = value.split(NUMERIC_SPLIT);
  return (
    <>
      {parts.map((part: string, index: number) =>
        NUMERIC_TOKEN.test(part) ? (
          <Ticker key={`${part}-${index}`} value={part} />
        ) : (
          <span key={`${part}-${index}`}>{part}</span>
        ),
      )}
    </>
  );
}

export default function DataSection() {
  const reduced = useMotionTier() === 'reduced';
  const timelineRef = useRef<HTMLDivElement>(null);
  const progress = useScrollProgress(timelineRef);
  const fill: number = reduced ? 1 : progress;

  return (
    <SectionShell
      id="data"
      labelledBy="beidou-data-title"
      index="13"
      name="数据与时间线"
    >
      <SectionHeading
        id="beidou-data-title"
        title="关键指标全部来自真实运行记录"
        description="数字都不大，但全部真实可追溯——未做外推。数据截至 2026-11-28。"
      />

      <Sequence className="mt-10" stagger={0.05}>
        <div className="hidden md:block">
          <div className="grid grid-cols-[14rem_minmax(0,1fr)] gap-8 pb-3 text-xs text-bd-fg-muted">
            <span>指标</span>
            <span>口径</span>
          </div>
          <Hairline />
        </div>
        <ul>
          {dataMetrics.map((metric: DataMetric) => (
            <SweepRow
              key={metric.label}
              as="li"
              className={`${LEDGER_ROW} py-5`}
            >
              <span className="font-display text-3xl leading-none tabular-nums text-bd-fg md:text-4xl">
                <MetricValue value={metric.value} />
              </span>
              <span className="flex flex-col gap-1">
                <span className="text-sm text-bd-fg">{metric.label}</span>
                <span className="text-xs leading-5 text-bd-fg-muted">
                  {metric.note}
                </span>
              </span>
            </SweepRow>
          ))}
        </ul>
      </Sequence>

      <div id="data-quality" className="mt-12 scroll-mt-24">
        <h3 className="text-lg font-semibold text-bd-fg">质量口径</h3>
        <Sequence className="mt-4" stagger={0.06}>
          <ul>
            {qualityMetrics.map((metric: DataMetric) => (
              <SweepRow
                key={metric.label}
                as="li"
                className={`${LEDGER_ROW} py-4`}
              >
                <span className="font-display text-2xl leading-none tabular-nums text-bd-accent-soft md:text-3xl">
                  <MetricValue value={metric.value} />
                </span>
                <span className="flex flex-col gap-1">
                  <span className="text-sm text-bd-fg">{metric.label}</span>
                  <span className="text-xs leading-5 text-bd-fg-muted">
                    {metric.note}
                  </span>
                </span>
              </SweepRow>
            ))}
          </ul>
        </Sequence>
      </div>

      <div id="data-case" className="mt-16 scroll-mt-24">
        <Hairline />
        <div className="mt-10 grid gap-10 lg:grid-cols-[0.9fr_1.1fr] lg:gap-16">
          <div>
            <h3 className="text-xl font-semibold leading-snug text-bd-fg md:text-2xl">
              真实使用案例：防火墙日志分析专家
            </h3>
            <p className="mt-3 text-sm leading-6 text-bd-fg-muted">
              不是压测数据，是真实运维场景里长出来的记忆资产。
            </p>
            <div className="mt-8 grid grid-cols-2 gap-6">
              <div className="border-t border-bd-border pt-4">
                <div className="font-display text-3xl leading-none tabular-nums text-bd-fg md:text-4xl">
                  <Ticker value="8,359" />
                </div>
                <div className="mt-2 text-xs text-bd-fg-muted">实体</div>
              </div>
              <div className="border-t border-bd-border pt-4">
                <div className="font-display text-3xl leading-none tabular-nums text-bd-fg md:text-4xl">
                  <Ticker value="11,588" />
                </div>
                <div className="mt-2 text-xs text-bd-fg-muted">关系</div>
              </div>
            </div>
            <p className="mt-8 border-l border-bd-accent pl-4 text-sm leading-6 text-bd-fg-muted">
              记忆已成资产，不是一次性的聊天记录。
            </p>
          </div>

          <Sequence stagger={0.06}>
            <ul>
              {adopterPoints.map((point: AdopterPoint, index: number) => (
                <SweepRow
                  key={point.title}
                  as="li"
                  className="grid grid-cols-[2.5rem_minmax(0,1fr)] gap-4 border-b border-bd-border py-5 first:border-t"
                >
                  <span
                    aria-hidden="true"
                    className="font-display text-2xl leading-none tabular-nums text-bd-accent-soft"
                  >
                    0<Ticker value={String(index + 1)} />
                  </span>
                  <span>
                    <span className="block text-base font-semibold text-bd-fg">
                      {point.title}
                    </span>
                    <span className="mt-1 block text-sm leading-6 text-bd-fg-muted">
                      {point.description}
                    </span>
                  </span>
                </SweepRow>
              ))}
            </ul>
          </Sequence>
        </div>
      </div>

      <div id="data-tables" className="mt-16 scroll-mt-24">
        <div>
          <div className="flex flex-wrap items-baseline justify-between gap-2 pb-3">
            <h3 className="text-lg font-semibold text-bd-fg">数据模型 · 六组</h3>
            <span className="text-sm text-bd-fg-muted">
              <span className="font-display text-lg tabular-nums text-bd-accent-soft">
                <Ticker value="23" />
              </span>{' '}
              张业务表
            </span>
          </div>
          <Hairline />
        </div>
        <Sequence className="mt-1" stagger={0.04}>
          <ul>
            {tableGroups.map((group: TableGroup) => (
              <SweepRow
                key={group.name}
                as="li"
                className="grid gap-2 border-b border-bd-border py-4 md:grid-cols-[10rem_minmax(0,1fr)_3rem] md:items-baseline md:gap-6"
              >
                <span className="text-sm text-bd-fg">{group.name}</span>
                <span className="text-xs leading-6 text-bd-fg-muted">
                  {group.items.join(' · ')}
                </span>
                <span className="font-display text-xl leading-none tabular-nums text-bd-fg-muted md:text-right">
                  <Ticker value={String(group.count)} />
                </span>
              </SweepRow>
            ))}
          </ul>
        </Sequence>
        <p className="pt-4 text-xs leading-5 text-bd-fg-muted">
          另有 2 张迁移记录表由启动流程自动维护，不计入业务语义。
        </p>
      </div>

      <div id="data-timeline" className="mt-16 scroll-mt-24">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-lg font-semibold text-bd-fg">四阶段演进</h3>
          <p className="text-xs text-bd-fg-muted">
            阶段划分与数据均来自项目运行记录
          </p>
        </div>
        <div ref={timelineRef} className="relative mt-8">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 hidden h-px bg-bd-veil-08 lg:block"
          >
            <div
              className="h-full origin-left bg-bd-accent"
              style={{ transform: `scaleX(${fill})` }}
            />
          </div>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute bottom-0 left-0 top-0 w-px bg-bd-veil-08 lg:hidden"
          >
            <div
              className="h-full w-full origin-top bg-bd-accent"
              style={{ transform: `scaleY(${fill})` }}
            />
          </div>

          <Sequence stagger={0.07}>
            <ol className="grid gap-8 lg:grid-cols-4 lg:gap-6">
              {timeline.map((item: TimelineItem, index: number) => {
                const isLast = index === timeline.length - 1;
                return (
                  <SweepRow
                    key={item.title}
                    as="li"
                    className="relative border-l border-bd-border pl-6 lg:border-l-0 lg:border-t lg:pl-0 lg:pt-7"
                  >
                    <span
                      aria-hidden="true"
                      className={
                        isLast
                          ? 'absolute -left-[3px] top-0 size-1.5 rounded-full bg-bd-accent lg:left-0 lg:top-[-3px]'
                          : 'absolute -left-[3px] top-0 size-1.5 rounded-full bg-bd-accent-soft lg:left-0 lg:top-[-3px]'
                      }
                    />
                    <div className="flex items-baseline justify-between gap-3 lg:block">
                      <span
                        className={
                          isLast
                            ? 'font-display text-4xl leading-none tabular-nums text-bd-accent md:text-5xl'
                            : 'font-display text-4xl leading-none tabular-nums text-bd-fg-muted md:text-5xl'
                        }
                      >
                        0<Ticker value={String(index + 1)} />
                      </span>
                      <span className="font-display text-sm text-bd-fg-muted lg:mt-5 lg:block">
                        {item.date}
                      </span>
                    </div>
                    <h4 className="mt-2 text-base font-semibold text-bd-fg md:text-lg">
                      {item.title}
                    </h4>
                    <p className="mt-2 text-sm leading-6 text-bd-fg-muted">
                      {item.description}
                    </p>
                  </SweepRow>
                );
              })}
            </ol>
          </Sequence>
        </div>
      </div>

      <div className="mt-14">
        <Hairline />
        <p className="pt-5 text-xs leading-5 text-bd-fg-muted">
          数据截至 <span className="font-display">2026-11-28</span> ·
          实测案例非全量统计 · 当前版本{' '}
          <span className="font-display">v1.95.0</span>（
          <span className="font-display">2026-12-18</span>）
        </p>
      </div>
    </SectionShell>
  );
}
