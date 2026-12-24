import { CornerDownRight } from 'lucide-react';

import { recallFacts, recallLanes, recallStages } from '@/data/beidou';
import type { RecallLane, RecallStage } from '@/data/beidou';
import RecallFlowCanvas from './RecallFlowCanvas';
import SectionHeading from './SectionHeading';
import SectionShell from './SectionShell';
import { Sequence, SequenceItem } from './Sequence';
import Ticker from './Ticker';
import TiltPanel from './TiltPanel';

const LANE_OPACITY = [0.9, 0.72, 0.56, 0.42, 0.3, 0.24];
const STAGE_LABELS = recallStages.map((stage: RecallStage) => stage.title);
const GRAY_FLAGS = recallLanes.map((lane: RecallLane) => Boolean(lane.gray));

export default function RecallSection() {
  return (
    <SectionShell
      id="recall"
      labelledBy="beidou-recall-title"
      index="06"
      name="召回"
      className="border-y border-bd-border"
    >
      <SectionHeading
        id="beidou-recall-title"
        title="六路召回，坏一路也不塌"
        description="单一检索对精确词、实体关系、时间先后都不敏感，所以六路并行；融合后还有一层大模型重排，第六路按库灰度。"
      />

      <div className="mt-14 grid gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] lg:items-stretch">
        <Sequence className="min-w-0">
          <SequenceItem variant="fade" className="h-full">
            <TiltPanel className="bd-panel relative h-full overflow-hidden rounded-2xl p-3 md:p-5">
              <div className="relative aspect-[4/3] w-full sm:aspect-[16/10] lg:aspect-[16/9]">
                <RecallFlowCanvas
                  className="absolute inset-0 h-full w-full"
                  stageLabels={STAGE_LABELS}
                  grayFlags={GRAY_FLAGS}
                />
              </div>
            </TiltPanel>
          </SequenceItem>
        </Sequence>

        <div className="flex min-w-0 flex-col gap-6">
          <Sequence stagger={0.05} className="bd-panel-soft rounded-2xl p-4 md:p-5">
            <ol className="divide-y divide-bd-border">
              {recallLanes.map((lane: RecallLane, index: number) => (
                <SequenceItem
                  key={lane.name}
                  as="li"
                  variant="rise"
                  className="grid grid-cols-[1.75rem_minmax(0,1fr)] gap-3 py-2.5 first:pt-0 last:pb-0"
                >
                  <span style={{ opacity: LANE_OPACITY[index] ?? 0.3 }}>
                    <Ticker
                      value={String(index + 1)}
                      className={`font-display text-sm leading-6 ${
                        lane.gray ? 'text-bd-fg-muted' : 'text-bd-cool'
                      }`}
                    />
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                      <span
                        className={`text-sm ${
                          lane.gray ? 'text-bd-fg-muted' : 'text-bd-fg'
                        }`}
                      >
                        {lane.name}
                      </span>
                      <span className="font-display text-xs tracking-[0.12em] text-bd-fg-muted">
                        {lane.en}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs leading-5 text-bd-fg-muted">
                      {lane.hint}
                    </p>
                  </div>
                </SequenceItem>
              ))}
            </ol>
          </Sequence>

          <Sequence stagger={0.07} className="min-w-0">
            <ol className="border-t border-bd-border">
              {recallStages.map((stage: RecallStage) => (
                <SequenceItem
                  key={stage.index}
                  as="li"
                  variant="rise"
                  className="grid grid-cols-[2.5rem_minmax(0,1fr)] gap-3 border-b border-bd-border py-4"
                >
                  <Ticker
                    value={stage.index}
                    className="font-display text-2xl leading-none text-bd-cool"
                  />
                  <div className="min-w-0">
                    <h3 className="text-sm font-semibold text-bd-fg md:text-base">
                      {stage.title}
                    </h3>
                    <p className="mt-1.5 text-xs leading-5 text-bd-fg-muted md:text-sm md:leading-6">
                      {stage.description}
                    </p>
                  </div>
                </SequenceItem>
              ))}
            </ol>
          </Sequence>
        </div>
      </div>

      <Sequence stagger={0.05} className="mt-6">
        <SequenceItem variant="fade">
          <div className="flex items-start gap-2 border-l border-bd-cool pl-3 text-xs leading-6 text-bd-fg-muted">
            <CornerDownRight
              size={13}
              strokeWidth={1.7}
              className="mt-1 shrink-0 text-bd-cool"
            />
            第六路「记忆链接扩散」按库开关，目前灰度中：图扩只作为融合中的一路，500ms 硬超时后降级为空命中，其余五路照常出结果。
          </div>
        </SequenceItem>
      </Sequence>

      <Sequence stagger={0.05} className="mt-6">
        <SequenceItem variant="fade">
          <ul className="flex flex-wrap items-center gap-x-5 gap-y-2 border-y border-bd-border py-3 text-xs leading-5 text-bd-fg-muted">
            {recallFacts.map((fact: string) => (
              <li key={fact} className="flex items-center gap-2 tabular-nums">
                <span
                  aria-hidden="true"
                  className="size-1 rounded-full bg-bd-cool"
                />
                {fact}
              </li>
            ))}
          </ul>
        </SequenceItem>
      </Sequence>

      <p className="mx-auto mt-6 max-w-3xl text-center text-xs leading-6 text-bd-fg-muted">
        六路并行后按 RRF 倒数排名融合，静默的一路不会稀释结果；多路同时命中再加权。中文侧自建分词与二元组，中文查询优先。
      </p>
    </SectionShell>
  );
}
