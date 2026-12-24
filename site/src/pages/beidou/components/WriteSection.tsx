import { motion, type Variants } from 'framer-motion';
import { Check } from 'lucide-react';

import { writeLayers, writeSteps } from '@/data/beidou';
import type { WriteLayer, WriteStep } from '@/data/beidou';
import {
  DURATION,
  EASE_IN_OUT,
  EASE_OUT,
  useInViewOnce,
  useMotionTier,
} from '../motion';
import { Sequence, SequenceItem } from './Sequence';
import SectionHeading from './SectionHeading';
import SectionShell from './SectionShell';
import Ticker from './Ticker';

const RECEIPT_TAGS = ['自然语言', '秒级返回受理号', '不阻塞主流程'];
const RECEIPT_SEGMENTS = 18;
const RECEIPT_FILLED = 12;
const AXIS_DOT_DELAYS = [0, 0.34, 0.68];

export default function WriteSection() {
  const reduced = useMotionTier() === 'reduced';
  const [timelineRef, timelineSeen] = useInViewOnce<HTMLDivElement>(0.2);

  const receiptContainer: Variants = {
    hidden: {},
    visible: {
      transition: {
        staggerChildren: reduced ? 0 : 0.045,
        delayChildren: reduced ? 0 : 0.15,
      },
    },
  };

  const receiptSegment: Variants = reduced
    ? {
        hidden: { opacity: 0 },
        visible: {
          opacity: 1,
          transition: { duration: 0.18, ease: 'easeOut' },
        },
      }
    : {
        hidden: { opacity: 0 },
        visible: {
          opacity: 1,
          transition: { duration: DURATION.ui, ease: EASE_OUT },
        },
      };

  return (
    <SectionShell
      id="write"
      labelledBy="beidou-write-title"
      index="05"
      name="写入"
    >
      <SectionHeading
        id="beidou-write-title"
        title="先受理，再理解"
        description="新经验秒级受理，不阻塞智能体主流程；系统自动理解、结构化，数十秒内入库。"
      />

      <Sequence stagger={0.07} className="mt-14">
        <div ref={timelineRef} className="relative">
          <ol className="border-t border-bd-border">
            {writeSteps.map((step: WriteStep) => (
              <SequenceItem
                key={step.index}
                as="li"
                variant="rise"
                className="grid grid-cols-[3.25rem_minmax(0,1fr)] gap-4 border-b border-bd-border py-6 md:grid-cols-[6rem_minmax(0,1fr)] md:gap-8"
              >
                <span className="font-display text-3xl leading-none tabular-nums text-bd-accent md:text-4xl">
                  {step.index}
                </span>
                <div className="relative pl-5 md:pl-8">
                  <span
                    aria-hidden="true"
                    className="absolute -left-[3.5px] top-2 size-1.5 rotate-45 border border-bd-accent bg-bd-bg"
                  />
                  <h3 className="text-lg font-semibold text-bd-fg md:text-xl">
                    {step.title}
                  </h3>
                  <p className="mt-2 max-w-2xl text-sm leading-6 text-bd-fg-muted md:leading-7">
                    {step.description}
                  </p>
                </div>
              </SequenceItem>
            ))}
          </ol>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-[4.25rem] w-px md:left-[8rem]"
          >
            <svg
              viewBox="0 0 1 100"
              preserveAspectRatio="none"
              className="h-full w-full overflow-visible"
            >
              <motion.path
                d="M0.5 0 V100"
                fill="none"
                stroke="var(--bd-border)"
                strokeWidth={1}
                vectorEffect="non-scaling-stroke"
                initial={reduced ? { opacity: 0 } : { pathLength: 0 }}
                animate={
                  reduced
                    ? {
                        opacity: 1,
                        transition: { duration: 0.18, ease: 'easeOut' },
                      }
                    : timelineSeen
                      ? {
                          pathLength: 1,
                          transition: {
                            duration: DURATION.reveal,
                            ease: EASE_OUT,
                          },
                        }
                      : { pathLength: 0 }
                }
              />
            </svg>
            {!reduced &&
              timelineSeen &&
              AXIS_DOT_DELAYS.map((delay: number, dotIndex: number) => (
                <motion.span
                  key={dotIndex}
                  className="absolute left-1/2 top-0 -ml-[3px] size-1.5 rounded-full bg-bd-accent"
                  initial={{ top: '0%', opacity: 0 }}
                  animate={{ top: ['0%', '100%'], opacity: [0, 1, 1, 0] }}
                  transition={{
                    top: { duration: 1.05, ease: EASE_IN_OUT, delay },
                    opacity: {
                      duration: 1.05,
                      times: [0, 0.12, 0.86, 1],
                      delay,
                    },
                  }}
                />
              ))}
          </div>
        </div>
      </Sequence>

      <div
        id="write-flow"
        className="mt-6 grid scroll-mt-24 gap-4 lg:grid-cols-[0.9fr_1.1fr]"
      >
        <Sequence className="min-w-0">
          <SequenceItem
            variant="rise"
            className="bd-panel flex h-full flex-col justify-between rounded-2xl p-6 md:p-8"
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs leading-5 text-bd-fg-muted">
                  原始经验 · 一次提交
                </span>
                <span className="inline-flex items-center gap-1.5 text-xs leading-5 text-bd-accent-soft">
                  <Check size={12} strokeWidth={1.8} />
                  已受理
                </span>
              </div>
              <p className="mt-6 text-base leading-8 text-bd-fg-muted md:text-lg">
                今天把 F1020 的一次外联告警处置完了：先核对出口链路，再按封禁批次流程写入操作表；同类告警在周一上午更集中。
              </p>
            </div>

            <div className="bd-panel-inset mt-8 rounded-xl p-4">
              <div className="flex items-center justify-between text-xs leading-5 text-bd-fg-muted">
                <span>受理回执</span>
                <span className="font-display tabular-nums text-bd-accent-soft">
                  秒级
                </span>
              </div>
              <div className="mt-2 flex items-center gap-2 text-xs leading-5 text-bd-fg-muted">
                <Check size={12} className="text-bd-accent" />
                已受理 · 后台理解中
              </div>
              <motion.div
                aria-hidden="true"
                initial="hidden"
                whileInView="visible"
                viewport={{ once: true, amount: 0.6 }}
                variants={receiptContainer}
                className="mt-3 flex h-1 gap-1"
              >
                {Array.from(
                  { length: RECEIPT_SEGMENTS },
                  (_unused: unknown, segmentIndex: number) =>
                    segmentIndex < RECEIPT_FILLED ? (
                      <motion.span
                        key={segmentIndex}
                        variants={receiptSegment}
                        className="h-full flex-1 rounded-full bg-bd-accent"
                      />
                    ) : (
                      <span
                        key={segmentIndex}
                        className="h-full flex-1 rounded-full bg-bd-veil-16"
                      />
                    ),
                )}
              </motion.div>
              <p className="mt-2 text-xs leading-5 text-bd-fg-muted">
                结构化入五层 · 数十秒内完成（示意）
              </p>
            </div>

            <ul className="mt-6 flex flex-wrap gap-x-5 gap-y-2 text-xs leading-5 text-bd-fg-muted">
              {RECEIPT_TAGS.map((tag: string) => (
                <li key={tag} className="flex items-center gap-2">
                  <span
                    aria-hidden="true"
                    className="size-1 rounded-full bg-bd-accent"
                  />
                  {tag}
                </li>
              ))}
            </ul>
          </SequenceItem>
        </Sequence>

        <Sequence className="min-w-0" stagger={0.08}>
          <SequenceItem
            variant="rise"
            className="bd-panel-soft h-full rounded-2xl p-5 md:p-6"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs leading-5 text-bd-fg-muted">
                自动理解 · 结构化入五层
              </span>
              <span className="font-display text-xs tracking-[0.12em] text-bd-accent">
                数十秒
              </span>
            </div>
            <ol className="mt-5 border-t border-bd-border">
              {writeLayers.map((layer: WriteLayer, index: number) => (
                <SequenceItem
                  key={layer.name}
                  as="li"
                  variant="wipe"
                  className="grid grid-cols-[2rem_minmax(0,1fr)] gap-x-3 gap-y-1 border-b border-bd-border py-3"
                >
                  <span className="font-display text-base leading-6 tabular-nums text-bd-accent">
                    0
                    <Ticker value={String(index + 1)} duration={1} />
                  </span>
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                    <span className="text-sm text-bd-fg">{layer.name}</span>
                    <span className="font-display text-xs tracking-[0.12em] text-bd-fg-muted">
                      {layer.en}
                    </span>
                  </div>
                  <p className="col-start-2 text-xs leading-5 text-bd-fg-muted">
                    {layer.sample}
                  </p>
                </SequenceItem>
              ))}
            </ol>
          </SequenceItem>
        </Sequence>
      </div>

      <p className="mt-6 text-center text-xs leading-6 text-bd-fg-muted">
        重复内容二次提交返回 duplicate，在途也有幂等保护；每条记忆可追溯、可审计。
      </p>
    </SectionShell>
  );
}
