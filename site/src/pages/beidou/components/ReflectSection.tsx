import { ArrowRight, Archive } from 'lucide-react';

import { reflectCases } from '@/data/beidou';
import type { ReflectCase } from '@/data/beidou';
import ReflectMergeCanvas from './ReflectMergeCanvas';
import SectionHeading from './SectionHeading';
import SectionShell from './SectionShell';
import { Sequence, SequenceItem } from './Sequence';
import Ticker from './Ticker';
import TiltPanel from './TiltPanel';

const INSURANCE_RULES = [
  '合并项转入撤回存档，不是 DELETE',
  '存档带完整前像，可一键还原',
  '全程写信念账本，谁取代谁有账',
];

const WEEKLY_STEPS = ['巩固', '刷新', '反思', '推送'];

export default function ReflectSection() {
  return (
    <SectionShell
      id="reflect"
      labelledBy="beidou-reflect-title"
      index="09"
      name="反思"
    >
      <SectionHeading
        id="beidou-reflect-title"
        title="每周自动整理，归并不是删除"
        description="记忆只写不整理会越来越冗；系统每周自动归并、巩固，并推送摘要。"
      />

      <div id="reflect-cases" className="mt-14 scroll-mt-24">
        <Sequence
          className="grid gap-10 lg:grid-cols-2 lg:gap-12"
          stagger={0.08}
        >
          {reflectCases.map((item: ReflectCase, index: number) => (
            <SequenceItem key={item.title} className="min-w-0">
              <article className="flex h-full flex-col">
                <div className="flex items-baseline gap-4">
                  <span className="font-display text-2xl leading-none tabular-nums text-bd-fg-muted">
                    0{index + 1}
                  </span>
                  <div className="min-w-0">
                    <h3 className="text-lg font-semibold text-bd-fg">
                      {item.title}
                    </h3>
                    <p className="mt-1 text-sm leading-6 text-bd-fg-muted">
                      {item.caption}
                    </p>
                  </div>
                </div>

                <div className="mt-5 grid grid-cols-[1fr_auto_1fr] items-end gap-3 border-y border-bd-border py-4">
                  <div>
                    <div className="text-xs text-bd-fg-muted">归并前</div>
                    <Ticker
                      value={String(item.before)}
                      className="mt-1 block font-display text-3xl font-semibold leading-none text-bd-fg-muted md:text-4xl"
                    />
                  </div>
                  <ArrowRight
                    size={18}
                    aria-hidden="true"
                    className="mb-1 text-bd-accent"
                  />
                  <div className="text-right">
                    <div className="text-xs text-bd-fg-muted">归并后</div>
                    <Ticker
                      value={String(item.after)}
                      className="mt-1 block font-display text-3xl font-semibold leading-none text-bd-accent md:text-4xl"
                    />
                  </div>
                </div>

                <TiltPanel
                  maxTilt={4}
                  className="bd-panel mt-5 h-[248px] rounded-2xl sm:h-[268px]"
                >
                  <ReflectMergeCanvas
                    before={item.before}
                    after={item.after}
                    className="absolute inset-0 h-full w-full"
                  />
                </TiltPanel>

                <div className="mt-4 flex items-center justify-between gap-3 border-t border-bd-border pt-3 text-xs text-bd-fg-muted">
                  <span className="flex items-center gap-2">
                    <Archive
                      size={14}
                      aria-hidden="true"
                      className="shrink-0"
                    />
                    撤回存档 · 可还原
                  </span>
                  <Ticker
                    value={String(item.before - item.after)}
                    className="font-display text-base text-bd-fg-muted"
                  />
                </div>
              </article>
            </SequenceItem>
          ))}
        </Sequence>
      </div>

      <Sequence className="mt-12" stagger={0.06}>
        <SequenceItem className="border-t border-bd-border pt-6">
          <p className="max-w-3xl text-sm leading-7 text-bd-fg-muted">
            同样的库，整理后上下文的信噪比更高：归并掉的都是重复表达，不是信息。
          </p>
        </SequenceItem>

        <SequenceItem className="mt-6 grid gap-3 border-t border-bd-border py-6 md:grid-cols-[12rem_minmax(0,1fr)] md:gap-10">
          <div className="flex items-baseline gap-2">
            <span className="font-display text-4xl leading-none tabular-nums text-bd-accent">
              0
            </span>
            <span className="text-sm text-bd-fg-muted">条丢失</span>
          </div>
          <p className="text-sm leading-7 text-bd-fg-muted">
            实测案例，非全量统计；撤回存档可还原。
          </p>
        </SequenceItem>

        <SequenceItem className="grid gap-3 border-t border-bd-border py-6 md:grid-cols-[12rem_minmax(0,1fr)] md:gap-10">
          <h3 className="text-sm text-bd-fg-muted">归并的三重保险</h3>
          <ul className="divide-y divide-bd-border text-sm leading-6 text-bd-fg">
            {INSURANCE_RULES.map((rule) => (
              <li key={rule} className="py-2 first:pt-0 last:pb-0">
                {rule}
              </li>
            ))}
          </ul>
        </SequenceItem>

        <SequenceItem className="grid gap-3 border-t border-bd-border py-6 md:grid-cols-[12rem_minmax(0,1fr)] md:gap-10">
          <h3 className="text-sm text-bd-fg-muted">每周自动执行</h3>
          <div>
            <div className="flex flex-wrap items-center gap-2 text-sm text-bd-fg">
              {WEEKLY_STEPS.map((step, index) => (
                <span key={step} className="flex items-center gap-2">
                  {index > 0 && (
                    <ArrowRight
                      size={12}
                      aria-hidden="true"
                      className="text-bd-fg-muted"
                    />
                  )}
                  {step}
                </span>
              ))}
            </div>
            <p className="mt-3 text-xs leading-5 text-bd-fg-muted">
              新增不足 3 条不触发模型调用，避免制造噪声。
            </p>
          </div>
        </SequenceItem>
      </Sequence>
    </SectionShell>
  );
}
