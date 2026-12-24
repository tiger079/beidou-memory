import { motion, type Variants } from 'framer-motion';
import { Quote } from 'lucide-react';
import { useRef, type PointerEvent, type ReactNode } from 'react';

import {
  capabilityPills,
  compareRows,
  differentiators,
  painPoints,
  ragRows,
  type CompareRow,
  type Differentiator,
  type PainPoint,
  type RagRow,
} from '@/data/beidou';
import { cn } from '@/lib/utils';
import { DURATION, EASE_OUT, useMotionTier } from '../motion';
import SectionHeading from './SectionHeading';
import SectionShell from './SectionShell';
import { Sequence, SequenceItem } from './Sequence';
import Ticker from './Ticker';

const COMPARE_COLUMNS = [
  { key: 'mem0', label: 'Mem0 / MemOS' },
  { key: 'zep', label: 'Zep' },
  { key: 'letta', label: 'Letta（MemGPT）' },
  { key: 'langmem', label: 'LangMem' },
  { key: 'ossRef', label: '开源参考实现' },
] as const;

const STRIP_LEADING_ZERO = /^0+(?=\d)/;

const stripLeadingZero = (value: string): string =>
  value.replace(STRIP_LEADING_ZERO, '');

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

function HeaderRule() {
  const reduced = useMotionTier() === 'reduced';
  return (
    <motion.span
      aria-hidden="true"
      initial={reduced ? { opacity: 0 } : { scaleX: 0, opacity: 0 }}
      whileInView={reduced ? { opacity: 1 } : { scaleX: 1, opacity: 1 }}
      viewport={{ once: true, amount: 0 }}
      transition={
        reduced
          ? { duration: 0.18, ease: 'easeOut' }
          : { duration: DURATION.scene, delay: 0.1, ease: EASE_OUT }
      }
      className="pointer-events-none absolute inset-x-0 bottom-0 h-px origin-left bg-bd-border"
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

  const rowClassName: string = cn('relative', className);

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

function useTableReveal(): { container: Variants; row: Variants } {
  const reduced = useMotionTier() === 'reduced';
  const container: Variants = {
    hidden: {},
    visible: {
      transition: { staggerChildren: reduced ? 0 : 0.05 },
    },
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
        hidden: { opacity: 0, y: 10 },
        visible: {
          opacity: 1,
          y: 0,
          transition: { duration: DURATION.scene, ease: EASE_OUT },
        },
      };
  return { container, row };
}

export default function CompareSection() {
  const compareReveal = useTableReveal();
  const ragReveal = useTableReveal();

  return (
    <SectionShell
      id="compare"
      labelledBy="beidou-compare-title"
      index="02"
      name="差异对比"
    >
      <SectionHeading
        id="beidou-compare-title"
        title="不是更大的上下文，是更完整的记忆层"
        description="开源、可自部署的企业级多智能体记忆层。六路召回、技能卡、信念账本、一智能体一库——差异写在实现里，也写在这张表里。"
      />

      <Sequence className="mt-10" stagger={0.06}>
        <SequenceItem variant="fade" className="pb-6">
          <p className="max-w-3xl text-sm leading-7 text-bd-fg-muted md:text-base">
            {capabilityPills.join('，')}。
          </p>
        </SequenceItem>

        {differentiators.map((item: Differentiator) => (
          <SweepRow
            key={item.title}
            as="article"
            className="grid gap-3 border-t border-bd-border py-6 md:grid-cols-[5rem_minmax(0,0.9fr)_minmax(0,1.4fr)] md:gap-6 md:py-7"
          >
            <span className="font-display text-3xl leading-none tabular-nums text-bd-fg-muted md:text-4xl">
              0<Ticker value={stripLeadingZero(item.index)} />
            </span>
            <div>
              <h3 className="text-lg font-semibold text-bd-fg md:text-xl">
                {item.title}
              </h3>
              <p className="mt-1.5 text-sm font-medium leading-6 text-bd-accent-soft">
                {item.line}
              </p>
            </div>
            <div>
              <p className="text-sm leading-7 text-bd-fg-muted">
                {item.detail}
              </p>
              <p
                className={cn(
                  'mt-2 text-xs leading-5',
                  item.tag === '成立'
                    ? 'text-bd-accent-soft'
                    : 'text-bd-fg-muted',
                )}
              >
                {item.tag}
              </p>
            </div>
          </SweepRow>
        ))}
      </Sequence>

      <Sequence className="mt-16" stagger={0.06}>
        <SequenceItem variant="rise">
          <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
            <h3 className="text-2xl font-semibold text-bd-fg md:text-3xl">
              公开资料显示：与同类项目相比，只写站得住的差异
            </h3>
            <p className="max-w-md text-xs leading-5 text-bd-fg-muted md:text-sm md:leading-6">
              同类与开源参考依据公开资料整理，未逐一核实源码；北斗结论来自自身实现与实测。
            </p>
          </div>
        </SequenceItem>

        <SequenceItem variant="none" className="mt-6">
          <Hairline />
          <div id="compare-table" className="scroll-mt-24 overflow-x-auto">
            <table className="w-full min-w-[1080px] border-collapse text-left text-[13px] leading-6">
              <thead>
                <tr className="text-[13px] leading-6 text-bd-fg-muted">
                  <th className="sticky left-0 z-10 bg-bd-bg px-4 py-4 font-normal">
                    能力维度
                    <HeaderRule />
                  </th>
                  {COMPARE_COLUMNS.map((column: (typeof COMPARE_COLUMNS)[number]) => (
                    <th
                      key={column.key}
                      className="relative px-4 py-4 font-normal"
                    >
                      {column.label}
                      <HeaderRule />
                    </th>
                  ))}
                  <th className="relative bg-bd-veil-08 px-4 py-4 font-normal text-bd-accent-soft">
                    北斗
                    <HeaderRule />
                  </th>
                </tr>
              </thead>
              <motion.tbody
                variants={compareReveal.container}
                initial="hidden"
                whileInView="visible"
                viewport={{ once: true, amount: 0.05 }}
              >
                {compareRows.map((row: CompareRow) => (
                  <motion.tr
                    key={row.dimension}
                    variants={compareReveal.row}
                    className="border-b border-bd-border transition-colors last:border-0 hover:bg-bd-veil-04"
                  >
                    <td className="sticky left-0 z-10 bg-bd-bg px-4 py-4 align-top">
                      <div className="flex flex-col items-start gap-1">
                        <span className="text-bd-fg">{row.dimension}</span>
                        <span
                          className={cn(
                            'text-xs leading-5',
                            row.strength === 'solid'
                              ? 'text-bd-accent-soft'
                              : 'text-bd-fg-muted',
                          )}
                        >
                          {row.strength === 'solid' ? '成立' : '部分成立'}
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-4 align-top text-bd-fg-muted">
                      {row.mem0}
                    </td>
                    <td className="px-4 py-4 align-top text-bd-fg-muted">
                      {row.zep}
                    </td>
                    <td className="px-4 py-4 align-top text-bd-fg-muted">
                      {row.letta}
                    </td>
                    <td className="px-4 py-4 align-top text-bd-fg-muted">
                      {row.langmem}
                    </td>
                    <td className="px-4 py-4 align-top text-bd-fg-muted">
                      {row.ossRef}
                    </td>
                    <td className="bg-bd-veil-04 px-4 py-4 align-top text-bd-fg">
                      {row.ours}
                    </td>
                  </motion.tr>
                ))}
              </motion.tbody>
            </table>
          </div>
          <p className="mt-2 text-right text-xs text-bd-fg-muted md:hidden">
            左右滑动查看 7 个维度 →
          </p>
          <p className="mt-4 text-xs leading-5 text-bd-fg-muted">
            「部分成立」表示有这项能力，但不是独有优势。口径：面向单库万级记忆优化；中文为分词与检索优先，不是多语言领先。「开源参考实现」列取自我们参考的开源实现，非竞品。
          </p>
        </SequenceItem>
      </Sequence>

      <Sequence className="mt-16" stagger={0.06}>
        <SequenceItem variant="rise" className="pb-6">
          <h3 className="text-2xl font-semibold text-bd-fg md:text-3xl">
            为什么不是更大的上下文
          </h3>
          <p className="mt-3 max-w-2xl text-sm leading-7 text-bd-fg-muted md:text-base">
            上下文窗口、向量库、常见 RAG 解决的是「查资料」，不是「记住自己干过什么」。北斗负责模型记不住的那部分。
          </p>
        </SequenceItem>

        {painPoints.map((point: PainPoint, index: number) => (
          <SweepRow
            key={point.title}
            as="article"
            className="grid gap-3 border-t border-bd-border py-6 md:grid-cols-[5rem_minmax(0,1fr)_minmax(0,1.1fr)] md:gap-6 md:py-7"
          >
            <span className="font-display text-3xl leading-none tabular-nums text-bd-fg-muted md:text-4xl">
              0<Ticker value={String(index + 1)} />
            </span>
            <div>
              <h4 className="text-base font-semibold text-bd-fg md:text-lg">
                {point.title}
              </h4>
              <p className="mt-2 text-sm leading-6 text-bd-fg-muted">
                {point.description}
              </p>
            </div>
            <p className="flex items-start gap-2 border-l border-bd-accent pl-3 text-xs leading-5 text-bd-fg-muted md:text-sm md:leading-6">
              <Quote size={11} className="mt-1 shrink-0 text-bd-accent" />
              <span>{point.scene}</span>
            </p>
          </SweepRow>
        ))}

        <SequenceItem variant="none" className="mt-10">
          <p className="pb-4 text-base text-bd-fg">
            为什么 RAG / 向量库还不够
          </p>
          <Hairline />
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] border-collapse text-left text-[13px] leading-6">
              <thead>
                <tr className="text-[13px] leading-6 text-bd-fg-muted">
                  <th className="relative px-4 py-3.5 font-normal first:pl-0">
                    能力
                    <HeaderRule />
                  </th>
                  <th className="relative px-4 py-3.5 font-normal">
                    上下文窗口
                    <HeaderRule />
                  </th>
                  <th className="relative px-4 py-3.5 font-normal">
                    向量库
                    <HeaderRule />
                  </th>
                  <th className="relative px-4 py-3.5 font-normal">
                    常见 RAG
                    <HeaderRule />
                  </th>
                  <th className="relative bg-bd-veil-08 px-4 py-3.5 font-normal text-bd-accent-soft">
                    北斗
                    <HeaderRule />
                  </th>
                </tr>
              </thead>
              <motion.tbody
                variants={ragReveal.container}
                initial="hidden"
                whileInView="visible"
                viewport={{ once: true, amount: 0.05 }}
              >
                {ragRows.map((row: RagRow) => (
                  <motion.tr
                    key={row.capability}
                    variants={ragReveal.row}
                    className="border-b border-bd-border last:border-0"
                  >
                    <td className="px-4 py-4 text-bd-fg first:pl-0">
                      {row.capability}
                    </td>
                    <td className="px-4 py-4 text-bd-fg-muted">
                      {row.window}
                    </td>
                    <td className="px-4 py-4 text-bd-fg-muted">
                      {row.vector}
                    </td>
                    <td className="px-4 py-4 text-bd-fg-muted">{row.rag}</td>
                    <td className="bg-bd-veil-04 px-4 py-4 text-bd-fg">
                      {row.ours}
                    </td>
                  </motion.tr>
                ))}
              </motion.tbody>
            </table>
          </div>
          <p className="mt-2 text-right text-xs text-bd-fg-muted md:hidden">
            左右滑动查看完整表格 →
          </p>
        </SequenceItem>

        <SequenceItem variant="fade" className="mt-8">
          <p className="mx-auto max-w-3xl text-center text-sm leading-7 text-bd-fg-muted md:text-base md:leading-8">
            RAG 是「去查资料」，北斗是「记得自己干过什么」——
            <span className="text-bd-accent-soft">
              会遗忘得更有分寸，也会越用越准。
            </span>
          </p>
        </SequenceItem>
      </Sequence>
    </SectionShell>
  );
}
