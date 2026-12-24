import { ArrowRight, ShieldQuestion } from 'lucide-react';
import { motion, type Variants } from 'framer-motion';

import { contradictionRules, reliabilityMarks, skillRules } from '@/data/beidou';
import { DURATION, EASE_OUT, useMotionTier } from '../motion';
import ReliabilityScale from './ReliabilityScale';
import SectionHeading from './SectionHeading';
import SectionShell from './SectionShell';
import { Sequence, SequenceItem } from './Sequence';
import Ticker from './Ticker';

const LIFECYCLE = [
  { label: '候选', value: '0.5' },
  { label: '活跃', value: '0.75' },
  { label: '归档', value: '0.25' },
];

interface StarDot {
  x: number;
  y: number;
  r: number;
  opacity: number;
}

const ORBIT_DOTS: StarDot[] = [
  { x: 34, y: 44, r: 1.1, opacity: 0.45 },
  { x: 58, y: 156, r: 0.9, opacity: 0.3 },
  { x: 110, y: 28, r: 0.8, opacity: 0.35 },
  { x: 148, y: 160, r: 1, opacity: 0.28 },
  { x: 214, y: 24, r: 0.9, opacity: 0.36 },
  { x: 250, y: 164, r: 1.1, opacity: 0.3 },
  { x: 318, y: 40, r: 0.8, opacity: 0.4 },
  { x: 336, y: 156, r: 1, opacity: 0.3 },
  { x: 200, y: 148, r: 0.7, opacity: 0.24 },
  { x: 128, y: 52, r: 0.7, opacity: 0.24 },
];

interface RuleListProps {
  rules: string[];
  className?: string;
}

function RuleList({ rules, className }: RuleListProps) {
  const reduced = useMotionTier() === 'reduced';
  const container: Variants = {
    hidden: {},
    visible: { transition: { staggerChildren: reduced ? 0 : 0.07 } },
  };
  const row: Variants = reduced
    ? {
        hidden: { opacity: 0 },
        visible: {
          opacity: 1,
          transition: { duration: 0.18, ease: 'easeOut' },
        },
      }
    : {
        hidden: { opacity: 0, clipPath: 'inset(0 0 100% 0)' },
        visible: {
          opacity: 1,
          clipPath: 'inset(0 0 0 0)',
          transition: { duration: DURATION.scene, ease: EASE_OUT },
        },
      };

  return (
    <motion.ul
      initial="hidden"
      whileInView="visible"
      viewport={{ once: true, amount: 0.2 }}
      variants={container}
      className={className}
    >
      {rules.map((rule: string, index: number) => (
        <motion.li
          key={rule}
          variants={row}
          className="flex items-baseline gap-3 border-b border-bd-border py-3"
        >
          <span className="shrink-0 font-display text-xs tabular-nums text-bd-accent">
            {`0${index + 1}`}
          </span>
          <span className="min-w-0 text-sm leading-6 text-bd-fg-muted">
            {rule}
          </span>
        </motion.li>
      ))}
    </motion.ul>
  );
}

function ConsistencyDiagram() {
  const reduced = useMotionTier() === 'reduced';
  const container: Variants = {
    hidden: {},
    visible: { transition: { staggerChildren: reduced ? 0 : 0.12 } },
  };
  const draw: Variants = reduced
    ? { hidden: { opacity: 1 }, visible: { opacity: 1 } }
    : {
        hidden: { opacity: 0, pathLength: 0 },
        visible: {
          opacity: 1,
          pathLength: 1,
          transition: { duration: DURATION.reveal, ease: EASE_OUT },
        },
      };
  const fade: Variants = reduced
    ? { hidden: { opacity: 1 }, visible: { opacity: 1 } }
    : {
        hidden: { opacity: 0 },
        visible: {
          opacity: 1,
          transition: { duration: DURATION.scene, ease: EASE_OUT },
        },
      };
  const fadeSoft: Variants = reduced
    ? { hidden: { opacity: 0.5 }, visible: { opacity: 0.5 } }
    : {
        hidden: { opacity: 0 },
        visible: {
          opacity: 0.5,
          transition: { duration: DURATION.scene, ease: EASE_OUT },
        },
      };

  return (
    <motion.svg
      aria-hidden="true"
      viewBox="0 0 360 190"
      preserveAspectRatio="xMidYMid slice"
      className="absolute inset-0 h-full w-full"
      initial="hidden"
      whileInView="visible"
      viewport={{ once: true, amount: 0.3 }}
      variants={container}
    >
      <motion.g
        variants={fadeSoft}
        className="text-bd-fg-muted"
        fill="currentColor"
      >
        {ORBIT_DOTS.map((dot: StarDot, index: number) => (
          <circle
            key={index}
            cx={dot.x}
            cy={dot.y}
            r={dot.r}
            fillOpacity={dot.opacity}
          />
        ))}
      </motion.g>

      <g fill="none" className="stroke-bd-border" strokeWidth="1">
        <motion.ellipse
          variants={draw}
          cx="180"
          cy="95"
          rx="150"
          ry="52"
          transform="rotate(-12 180 95)"
        />
        <motion.ellipse
          variants={draw}
          cx="180"
          cy="95"
          rx="118"
          ry="40"
          transform="rotate(14 180 95)"
        />
      </g>

      <g
        className="text-bd-fg-muted"
        fill="none"
        stroke="currentColor"
        strokeWidth="1"
        strokeOpacity="0.55"
      >
        <motion.path variants={draw} d="M70 57 L180 95 L292 132" />
      </g>

      <g
        className="text-bd-accent-soft"
        fill="none"
        stroke="currentColor"
        strokeWidth="1"
      >
        <motion.circle
          variants={draw}
          cx="180"
          cy="95"
          r="33"
          strokeOpacity="0.24"
        />
        <motion.circle
          variants={draw}
          cx="180"
          cy="95"
          r="24"
          strokeOpacity="0.6"
        />
      </g>

      <g className="text-bd-accent-soft" stroke="currentColor" strokeWidth="1">
        <motion.circle
          variants={draw}
          cx="70"
          cy="57"
          r="9"
          fill="none"
          strokeOpacity="0.35"
        />
        <motion.circle
          variants={fade}
          cx="70"
          cy="57"
          r="3.5"
          fill="currentColor"
          stroke="none"
        />
        <motion.line
          variants={draw}
          x1="70"
          y1="45"
          x2="70"
          y2="69"
          strokeOpacity="0.4"
        />
        <motion.line
          variants={draw}
          x1="58"
          y1="57"
          x2="82"
          y2="57"
          strokeOpacity="0.4"
        />
      </g>

      <g className="text-bd-fg" stroke="currentColor" strokeWidth="1">
        <motion.circle
          variants={draw}
          cx="292"
          cy="132"
          r="8"
          fill="none"
          strokeOpacity="0.28"
        />
        <motion.circle
          variants={fade}
          cx="292"
          cy="132"
          r="3"
          fill="currentColor"
          fillOpacity="0.8"
          stroke="none"
        />
      </g>
    </motion.svg>
  );
}

export default function TrustSection() {
  return (
    <SectionShell
      id="trust"
      labelledBy="beidou-trust-title"
      index="10"
      name="可信"
      className="border-y border-bd-border"
    >
      <SectionHeading
        id="beidou-trust-title"
        title="从「记得住」到「信得过」"
        description="技能可靠性评分与记忆一致性自检。两条机制，一个原则：不删除、留痕迹。"
      />

      <Sequence className="mt-14">
        <SequenceItem>
          <h3 className="text-lg font-semibold text-bd-fg md:text-xl">
            技能卡 · 操作技能自动沉淀
          </h3>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-bd-fg-muted">
            程序性记忆：触发条件、执行步骤、参数、示例、失效条件。
          </p>
        </SequenceItem>

        <SequenceItem className="mt-7 grid gap-6 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] lg:gap-10">
          <div className="bd-panel-inset relative h-[300px] w-full overflow-hidden rounded-2xl lg:h-auto lg:min-h-[360px]">
            <ReliabilityScale
              className="absolute inset-0 h-full w-full"
              marks={reliabilityMarks}
            />
          </div>

          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline gap-2">
              <Ticker
                value="0.5"
                className="font-display text-4xl leading-none font-semibold tabular-nums text-bd-accent-soft md:text-5xl"
              />
              <ArrowRight
                size={18}
                aria-hidden="true"
                className="text-bd-fg-muted"
              />
              <Ticker
                value="0.75"
                className="font-display text-4xl leading-none font-semibold tabular-nums text-bd-accent-soft md:text-5xl"
              />
            </div>
            <p className="mt-3 text-sm text-bd-fg-muted">
              首个技能 · 经实战验证晋升
            </p>

            <ul className="mt-6 border-t border-bd-border">
              {LIFECYCLE.map((stage, index) => (
                <li
                  key={stage.label}
                  className="flex items-baseline justify-between gap-4 border-b border-bd-border py-3"
                >
                  <span className="flex items-baseline gap-3 text-sm text-bd-fg-muted">
                    <span
                      aria-hidden="true"
                      className="font-display text-xs tabular-nums text-bd-fg-muted"
                    >
                      {`0${index + 1}`}
                    </span>
                    {stage.label}
                  </span>
                  <Ticker
                    value={stage.value}
                    className={`font-display text-base tabular-nums ${
                      stage.label === '活跃'
                        ? 'text-bd-accent-soft'
                        : 'text-bd-fg'
                    }`}
                  />
                </li>
              ))}
            </ul>

            <RuleList
              rules={skillRules}
              className="mt-6 border-t border-bd-border"
            />

            <div className="mt-6 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <span className="text-sm font-semibold text-bd-fg">试验留痕</span>
              <span className="text-xs text-bd-fg-muted">每次试验都留痕</span>
            </div>
            <div className="mt-2.5 flex flex-wrap items-center gap-2 text-sm">
              <span className="text-bd-accent-soft">首次通过 +0.25</span>
              <ArrowRight
                size={12}
                aria-hidden="true"
                className="text-bd-fg-muted"
              />
              <span className="font-display tabular-nums text-bd-fg">
                η 0.5 → 0.75
              </span>
            </div>
          </div>
        </SequenceItem>
      </Sequence>

      <Sequence className="mt-14 border-t border-bd-border pt-10">
        <SequenceItem>
          <h3 className="text-lg font-semibold text-bd-fg md:text-xl">
            记忆一致性自检
          </h3>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-bd-fg-muted">
            矛盾不静默覆盖：先自检，再人工裁决，最后记账。
          </p>
        </SequenceItem>

        <SequenceItem className="mt-7 grid gap-6 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] lg:gap-10">
          <div className="bd-panel-inset relative h-44 overflow-hidden rounded-2xl md:h-48">
            <ConsistencyDiagram />

            <span className="absolute left-4 top-4 text-xs text-bd-fg-muted">
              记忆 A
            </span>
            <span className="absolute bottom-4 right-4 text-xs text-bd-fg-muted">
              记忆 B
            </span>
            <span className="absolute left-1/2 top-1/2 flex -translate-x-1/2 -translate-y-1/2 items-center gap-1.5 whitespace-nowrap rounded-full border border-bd-border bg-bd-surface px-3 py-1.5 text-xs text-bd-accent-soft">
              <ShieldQuestion size={11} aria-hidden="true" />
              待裁决
            </span>
          </div>

          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1.5">
              <span className="text-sm text-bd-accent-soft">
                已裁决 · 保留 A
              </span>
              <span className="text-sm leading-6 text-bd-fg-muted">
                结论写信念账本；被取代的一方仍可查、可还原
              </span>
            </div>

            <RuleList
              rules={contradictionRules}
              className="mt-5 border-t border-bd-border"
            />

            <dl className="mt-6 border-t border-bd-border">
              <div className="flex items-baseline gap-4 border-b border-bd-border py-3">
                <dt className="w-16 shrink-0 font-display text-xs text-bd-fg-muted">
                  BEFORE
                </dt>
                <dd className="text-sm text-bd-fg-muted">
                  旧陈述 · 存前像
                </dd>
              </div>
              <div className="flex items-baseline gap-4 border-b border-bd-border py-3">
                <dt className="w-16 shrink-0 font-display text-xs text-bd-accent-soft">
                  AFTER
                </dt>
                <dd className="text-sm text-bd-fg-muted">新陈述 · 记账</dd>
              </div>
            </dl>
          </div>
        </SequenceItem>
      </Sequence>

      <p className="mt-8 border-t border-bd-border pt-5 text-sm leading-6 text-bd-fg-muted">
        铁律：矛盾巡检不删除、不降权、不修改任何记忆行。
      </p>
    </SectionShell>
  );
}
