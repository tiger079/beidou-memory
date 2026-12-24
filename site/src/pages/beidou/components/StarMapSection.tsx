import { starNodes } from '@/data/beidou';
import SectionHeading from './SectionHeading';
import SectionShell from './SectionShell';
import { Sequence, SequenceItem } from './Sequence';
import StarMap from './StarMap';
import Ticker from './Ticker';
import TiltPanel from './TiltPanel';

const LEGEND = [
  { label: '核心 IT 运维系统与流程', color: 'var(--bd-accent)' },
  { label: '动环与巡检设备', color: 'var(--bd-fg-muted)' },
  { label: '技能沉淀与周反思', color: 'var(--bd-accent-soft)' },
  { label: '命中连线与高亮', color: 'var(--bd-cool)' },
];

const STATS = [
  { value: '11', label: '实体节点' },
  { value: '10', label: '关系连线' },
];

export default function StarMapSection() {
  return (
    <SectionShell
      id="constellation"
      labelledBy="beidou-constellation-title"
      index="07"
      name="记忆星座"
    >
      <SectionHeading
        id="beidou-constellation-title"
        title="记忆长成一张网"
        description="实体与关系从中心向外生长成星座；连线延伸到哪里，节点就在哪里亮起。命中一个节点，就能顺藤摸出相邻的记忆。"
      />

      <div className="mt-14 grid gap-6 lg:grid-cols-[1.45fr_0.55fr] lg:gap-10">
        <TiltPanel className="bd-panel min-w-0 rounded-2xl p-3 md:p-6" maxTilt={3}>
          <StarMap />
        </TiltPanel>

        <Sequence className="flex min-w-0 flex-col" stagger={0.07}>
          {STATS.map((stat) => (
            <SequenceItem
              key={stat.label}
              className="flex items-baseline justify-between gap-4 border-b border-bd-border pb-4 pt-3 first:pt-0"
            >
              <Ticker
                value={stat.value}
                className="font-display text-4xl leading-none text-bd-fg md:text-5xl"
              />
              <span className="text-sm text-bd-fg-muted">{stat.label}</span>
            </SequenceItem>
          ))}

          <SequenceItem className="py-5">
            <p className="text-sm leading-7 text-bd-fg-muted">
              它对应六路里的
              <span className="text-bd-fg">实体图谱与链接扩散</span>
              两路：召回时命中一个节点，就能顺藤摸瓜，带出相邻的实体与关系。
            </p>
            <ul className="mt-4 divide-y divide-bd-border border-t border-bd-border">
              {LEGEND.map((item) => (
                <li
                  key={item.label}
                  className="flex items-center gap-3 py-2.5 text-sm text-bd-fg-muted"
                >
                  <span
                    aria-hidden="true"
                    className="size-1.5 shrink-0 rounded-full"
                    style={{ backgroundColor: item.color }}
                  />
                  {item.label}
                </li>
              ))}
            </ul>
          </SequenceItem>

          <SequenceItem className="border-t border-bd-border pt-5">
            <p className="text-xs text-bd-fg-muted">样例节点</p>
            <ul className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm text-bd-fg-muted">
              {starNodes.map((node) => (
                <li key={node.id} className="truncate">
                  {node.label}
                </li>
              ))}
            </ul>
            <p className="mt-4 text-xs leading-5 text-bd-fg-muted">
              样例取自首个接入者记忆库；节点与连线为示意，数据截至 2026-11-28。
            </p>
          </SequenceItem>
        </Sequence>
      </div>
    </SectionShell>
  );
}
