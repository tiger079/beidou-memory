import { Link } from 'react-router-dom';
import { ArrowRight, Bot, Database, ListChecks } from 'lucide-react';
import PageShell from '@client/src/components/memory/PageShell';
import { Button } from '@client/src/components/ui/button';

const STEPS = [
  {
    icon: Bot,
    title: '接入第一个智能体',
    body: '在「智能体」页注册智能体，填写名称与接入通道（API / MCP）。注册即代表这个智能体有了自己的长期记忆。',
  },
  {
    icon: Database,
    title: '自动创建对应记忆库',
    body: '一个智能体对应一个记忆库（1:1）。库 ID 由系统生成，随后写入的记忆、实体、技能卡与审计都归到这个库。',
  },
  {
    icon: ListChecks,
    title: '回到总览开始使用',
    body: '有库之后，侧栏的实体星座、任务中心、写入审计、治理与库内 16 个视图就会出现真实数据。',
  },
];

/**
 * 空库引导页（v1.85.1）。
 *
 * 没有库时库内导航不生成 `/banks/?view=` 这类空 id 链接，
 * 一律落到这里；页面本身说明「库从哪来」并给主行动，避免新客户卡住。
 */
const StartPage = () => (
  <PageShell
    title="开始使用"
    description="还没有记忆库：三步接入第一个智能体，库和库内视图会自动就绪。"
  >
    <div className="grid gap-3 lg:grid-cols-3">
      {STEPS.map((step, index) => (
        <section
          key={step.title}
          className="bd-card flex flex-col gap-2 rounded-2xl border border-border bg-card p-5"
        >
          <div className="flex items-center gap-2 text-primary">
            <step.icon className="h-4 w-4" aria-hidden />
            <span className="font-mono text-xs text-muted-foreground">
              {String(index + 1).padStart(2, '0')}
            </span>
          </div>
          <h2 className="text-base font-medium text-foreground">{step.title}</h2>
          <p className="text-sm leading-relaxed text-muted-foreground">{step.body}</p>
        </section>
      ))}
    </div>

    <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-card p-4">
      <p className="min-w-0 flex-1 text-sm text-muted-foreground">
        已经有智能体但还没库？先检查智能体是否处于「运行中」，停用状态不会创建新库。
      </p>
      <Button asChild size="sm">
        <Link to="/agents">
          去接入智能体
          <ArrowRight className="h-3.5 w-3.5" aria-hidden />
        </Link>
      </Button>
      <Button asChild size="sm" variant="outline">
        <Link to="/version-notes">看版本说明</Link>
      </Button>
    </div>
  </PageShell>
);

export default StartPage;
