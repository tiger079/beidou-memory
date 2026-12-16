import { lazy, Suspense } from 'react';
import { ShieldOff, Stethoscope } from 'lucide-react';
import PageShell from '@client/src/components/memory/PageShell';
import { Skeleton } from '@client/src/components/ui/skeleton';
import { SELF_HOST_BUILD } from '@client/src/runtime-flags';

const SetupPage = lazy(() => import('@client/src/pages/setup/SetupPage'));

const DeploySkeleton = () => (
  <div className="grid gap-4 md:grid-cols-2">
    {Array.from({ length: 4 }).map((_, index) => (
      <Skeleton key={index} className="h-40 w-full rounded-2xl" />
    ))}
  </div>
);

const HostedEmpty = () => (
  <PageShell
    title="部署体检"
    description="体检读取自部署实例的 /api/setup/health；托管形态没有这组接口。"
    icon={Stethoscope}
  >
    <section className="bd-card flex flex-col gap-3 rounded-2xl border border-dashed border-border bg-card/60 p-6 sm:p-8">
      <div className="flex items-center gap-2">
        <ShieldOff className="h-4 w-4 text-muted-foreground" aria-hidden />
        <h2 className="text-base font-medium text-foreground">仅自部署可用</h2>
      </div>
      <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">
        当前应用运行在平台托管形态，服务端没有注册 /api/setup/*，因此没有 13 组体检、修复动作与数据库迁移状态可读。
        这里不展示任何假健康分；需要体检时请使用自部署实例的同一页面。
      </p>
      <ul className="mt-1 flex flex-col gap-1.5 text-xs text-muted-foreground">
        <li>· 托管形态：数据库、向量与模型由平台托管，不做本地结构自检</li>
        <li>· 自部署形态：同一路由会渲染真实体检结果与修复任务</li>
        <li>· 本页不发起 /api/setup/health 请求，避免无意义的 404</li>
      </ul>
    </section>
  </PageShell>
);

const DeployPage = () => {
  if (!SELF_HOST_BUILD) return <HostedEmpty />;
  return (
    <Suspense fallback={<div className="p-6"><DeploySkeleton /></div>}>
      <SetupPage />
    </Suspense>
  );
};

export default DeployPage;
